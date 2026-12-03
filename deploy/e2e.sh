#!/usr/bin/env bash
# End-to-end checks against the real gateway for behavior the simulator only assumes.
# test.sh replays the simulator's scenarios; this script probes the edges of those assumptions
# (rule overlap, case, duplicate headers, path normalization, query strings, WAF on every listener,
# pool selection counts). It does not change the gateway or stop any server.
#
# Each check prints PASS / FAIL against the expected result, or OBSERVE when the behavior has not been
# confirmed yet (OBSERVE never fails the run). Once an OBSERVE result is confirmed on the real gateway,
# record it in the README with the date and turn it into an expect_* check.
#
# Usage:
#   AGW_PUBLIC_IP=<gateway public IP> ./e2e.sh   # N (pool selection count) defaults to 100
#   AGW_PUBLIC_IP=<gateway public IP> N=200 ./e2e.sh
#   AGW_PUBLIC_IP=<gateway public IP> CANARY_STEPS="70:30 50:50 0:100" ./e2e.sh   # also D: change the canary weights live
#   AGW_PUBLIC_IP=<gateway public IP> INFLIGHT=1 ./e2e.sh   # also D: in-flight requests during a weight change
#   AGW_PUBLIC_IP=<gateway public IP> INFLIGHT=1 SLOW_DELAY_MS=15000 ./e2e.sh   # D with 15 s responses
#   AGW_PUBLIC_IP=<gateway public IP> POOL_AFFINITY=1 ./e2e.sh   # also E: weighted pool selection with cookie affinity
# D changes the gateway (and sets 90:10 again at the end) through az rest; it needs az login and python3.
# D also adds temporary slow servers to both canary pools and removes them at the end (same needs).
#   AGW_PUBLIC_IP=<gateway public IP> MATCHER=1 ./e2e.sh   # also F: regex options ignoreCase / negate (temporary rules)
# E turns affinity on for hs-pool-web for the duration and off again at the end (same needs).
# F adds four temporary rules to advancedRoutingMap1 and removes them at the end (same needs).
# RG and AGW default to rg-agw-advrouting-demo / agwdemo-agw (deploy.sh defaults).
# Listener ports come from listeners.sh (the main.bicep ports); override one with LISTENER_<NAME>_PORT=<port>.
# Exit code: 0 when no check failed, 1 otherwise.
set -uo pipefail
: "${AGW_PUBLIC_IP:?Set AGW_PUBLIC_IP to the Application Gateway public IP address, without a port (deploy.sh prints it at the end)}"
case "$AGW_PUBLIC_IP" in *:*)
  echo "AGW_PUBLIC_IP takes the IP address only ($AGW_PUBLIC_IP has a port); the scripts take the port from the listener (LISTENER_<NAME>_PORT in listeners.sh)" >&2
  exit 2 ;;
esac
source "$(dirname "$0")/listeners.sh"
N="${N:-100}"
DESKTOP_UA="Mozilla/5.0 (Windows NT 10.0; Win64; x64) Edge/131.0"
IPHONE_UA="Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X)"
pass=0 fail=0 observe=0

# Sends one request and prints the result as "srv=<name>", "loc=<Location>", or "code=<HTTP code>".
probe() { # port, path, curl args...
  local port="$1" path="$2"; shift 2
  local out code srv loc
  out="$(curl -s -o /dev/null -D - --max-time 10 --path-as-is -A "$DESKTOP_UA" "$@" "http://$AGW_PUBLIC_IP:$port$path")"
  out="$(printf '%s' "$out" | tr -d '\r')"
  code="$(printf '%s\n' "$out" | head -1 | awk '{print $2}')"
  # head -1: with -I (HEAD) curl writes the headers to both stdout and -D.
  srv="$(printf '%s\n' "$out" | awk -F': ' 'tolower($1)=="x-backend-srv"{print $2}' | head -1)"
  loc="$(printf '%s\n' "$out" | awk -F': ' 'tolower($1)=="location"{print $2}' | head -1)"
  if [ -n "$srv" ]; then echo "srv=$srv"
  elif [ -n "$loc" ]; then echo "loc=$loc"
  else echo "code=${code:-ERR}"
  fi
}

report() { # status, id, label, expected, actual
  printf '%-7s %-4s %-46s expected %-28s got %s\n' "$1" "$2" "$3" "$4" "$5"
}

expect() { # id, label, expected (srv=... | loc=... | code=...), port, path, curl args...
  local id="$1" label="$2" want="$3"; shift 3
  local got; got="$(probe "$@")"
  if [ "$got" = "$want" ]; then pass=$((pass + 1)); report PASS "$id" "$label" "$want" "$got"
  else fail=$((fail + 1)); report FAIL "$id" "$label" "$want" "$got"
  fi
}

observe() { # id, label, note, port, path, curl args...
  local id="$1" label="$2" note="$3"; shift 3
  local got; got="$(probe "$@")"
  observe=$((observe + 1)); report OBSERVE "$id" "$label" "($note)" "$got"
}

# Sends N requests and checks how many reached one server: count within [min, max].
expect_count() { # id, label, server, min, max, port, path, curl args...
  local id="$1" label="$2" server="$3" min="$4" max="$5"; shift 5
  local tally hits
  tally="$(for _ in $(seq 1 "$N"); do probe "$@"; done | sort | uniq -c | sort -rn \
    | awk '{printf "%s%s:%d", sep, $2, $1; sep=" "}')"
  hits="$(printf '%s\n' "$tally" | tr ' ' '\n' | awk -F: -v s="srv=$server" '$1==s{print $2}')"
  hits="${hits:-0}"
  if [ "$hits" -ge "$min" ] && [ "$hits" -le "$max" ]; then
    pass=$((pass + 1)); report PASS "$id" "$label" "$server $min-$max/$N" "$tally"
  else
    fail=$((fail + 1)); report FAIL "$id" "$label" "$server $min-$max/$N" "$tally"
  fi
}

# ---------- D. Canary weight changes, new requests (opt-in: CANARY_STEPS) ----------
# Changes the weights of canaryMap / canary-split on the live gateway, one step at a time, while a
# background loop keeps sending requests to :8080 and :80 (5 per second each).
# A step passes when no request failed (non-2xx/3xx or timeout) during and after the update, and the
# srv-web share after the update is within 10 points of the configured share. main.bicep stays at 90:10;
# the script always sets 90:10 again on exit.
#
# Why az rest and not `az network application-gateway advanced-routing-map rule update`: the CLI (2.93.0)
# sends the whole gateway with API version 2026-01-01, and its schema has no backendAddressPoolsAndSettings
# or weight, so a CLI update could drop the multi-pool settings. az rest GETs and PUTs the gateway with
# API_VERSION (2026-03-01, the version main.bicep uses), changing only the two weights. GET returns
# the single backendAddressPool / backendHttpSettings next to backendAddressPoolsAndSettings, and PUT
# rejects both forms together, so the single form is dropped on multi-pool rules before the PUT.
# The PUT carries If-Match with the GET's ETag, so a change made by another test in between is not
# overwritten (the PUT fails with 412 instead).
# A CLI update on 2026-11-30 removed every multi-pool setting on the gateway (#148).
# Needs az login and python3.
#
# The monitor runs where this script runs, so the client's own network path counts too. On 2026-11-30
# one Mac on a home network saw about 1 in 10 TCP connections time out on every port (80, 8080, 8110)
# with no change at all; the same Mac over phone tethering, and VM 1 in Azure, saw 0 of 400. The drops
# were on that home network path (router or ISP), not in the gateway or on the Mac, and they make D1
# fail for reasons unrelated to the weight change. Run D from Azure (Cloud Shell or a VM) for a clean
# result; on that day, a monitor on VM 1 saw 0 failures in 2,240 requests per port over all four steps.
RG="${RG:-rg-agw-advrouting-demo}"
AGW="${AGW:-agwdemo-agw}"
API_VERSION="${API_VERSION:-2026-03-01}"
SETTLE="${SETTLE:-30}"   # seconds to wait after an update before counting the split
WATCH_LOG=""
WATCH_PID=""
GW_URL=""
GW_JSON=""
GW_ETAG=""
HERE="$(cd "$(dirname "$0")" && pwd)"

gw_url_init() {
  local sub
  sub="$(az account show --query id -o tsv)" || return 1
  GW_URL="https://management.azure.com/subscriptions/$sub/resourceGroups/$RG/providers/Microsoft.Network/applicationGateways/$AGW?api-version=$API_VERSION"
  GW_JSON="$(mktemp)"
}

# Reads (2 args: file) or writes (4 args: file, web, canary) the canary-split weights in a gateway JSON.
# Prints the weights as web:canary. Exits 1 when the rule or its two weighted pools are missing.
canary_weights_json() { # file [web canary]
  python3 - "$@" <<'PY'
import json, sys
path, new = sys.argv[1], sys.argv[2:]
gw = json.load(open(path))
try:
    amap = next(m for m in gw["properties"]["advancedRoutingMaps"] if m["name"] == "canaryMap")
    rule = next(r for r in amap["properties"]["advancedRoutingRules"] if r["name"] == "canary-split")
    pools = rule["properties"]["backendAddressPoolsAndSettings"]
except (KeyError, StopIteration):
    sys.exit("canaryMap / canary-split / backendAddressPoolsAndSettings not found in the gateway")
names = [p["backendAddressPool"]["id"].rsplit("/", 1)[-1] for p in pools]
if names != ["pool-web", "pool-canary"]:
    sys.exit(f"unexpected pools in canary-split: {names}")
if new:
    for p, w in zip(pools, new):
        p["weight"] = int(w)
    json.dump(gw, open(path, "w"))
print(":".join(str(p.get("weight")) for p in pools))
PY
}

current_weights() {
  az rest --method get --url "$GW_URL" > "$GW_JSON" && canary_weights_json "$GW_JSON"
}

# GET the whole gateway into GW_JSON and keep its ETag for the PUT.
gw_get() {
  az rest --method get --url "$GW_URL" > "$GW_JSON" || return 1
  GW_ETAG="$(python3 -c 'import json, sys; print(json.load(open(sys.argv[1]))["etag"])' "$GW_JSON")"
}

# PUT GW_JSON back and wait until the update finishes.
gw_put() {
  local state
  # GET also returns a single backendAddressPool / backendHttpSettings on rules that use
  # backendAddressPoolsAndSettings, and PUT rejects both forms together
  # (ApplicationGatewayRuleCannotReferenceMultiplePoolForms). Drop the single form on those rules.
  python3 - "$GW_JSON" <<'PY' || return 1
import json, sys
path = sys.argv[1]; gw = json.load(open(path)); p = gw["properties"]
rules = [r for m in p.get("advancedRoutingMaps", []) for r in m["properties"].get("advancedRoutingRules", [])]
for r in rules + p.get("requestRoutingRules", []):
    rp = r.get("properties", {})
    if rp.get("backendAddressPoolsAndSettings"):
        rp.pop("backendAddressPool", None); rp.pop("backendHttpSettings", None)
json.dump(gw, open(path, "w"))
PY
  # If-Match: if anything else updated the gateway after our GET, the PUT fails with 412
  # (PreconditionFailedEtagMismatch) instead of overwriting that change. Checked on 2026-11-30.
  if ! az rest --method put --url "$GW_URL" --headers "If-Match=$GW_ETAG" --body "@$GW_JSON" -o none; then
    echo "PUT refused. If the error is PreconditionFailed, the gateway changed after the GET (another" >&2
    echo "update ran at the same time); nothing was overwritten. Run again when it is idle." >&2
    return 1
  fi
  # The PUT returns while the gateway is still updating; wait for Succeeded.
  for _ in $(seq 1 120); do
    state="$(az rest --method get --url "$GW_URL" --query properties.provisioningState -o tsv)"
    [ "$state" = "Succeeded" ] && return 0
    [ "$state" = "Failed" ] && return 1
    sleep 10
  done
  return 1
}

set_weights() { # web, canary
  gw_get || return 1
  canary_weights_json "$GW_JSON" "$1" "$2" > /dev/null || return 1
  gw_put
}

watch_start() {
  WATCH_LOG="$(mktemp)"
  (
    while :; do
      for port in "$LISTENER_CANARY_PORT" "$LISTENER_HTTP_PORT"; do
        # Fields: epoch port code seconds [curl error message]
        line="$(curl -s -o /dev/null --max-time 5 -A "$DESKTOP_UA" \
          -w "%{http_code} %{time_total} %{errormsg}" "http://$AGW_PUBLIC_IP:$port/app/home" 2>/dev/null)"
        echo "$(date +%s) $port ${line:-000 5}"
      done
      sleep 0.2
    done
  ) >> "$WATCH_LOG" &
  WATCH_PID=$!
}

# Failed requests (code 000 = timeout or reset, or 4xx/5xx) logged at or after a given epoch second.
watch_failures_since() { # epoch, port
  awk -v t="$1" -v p="$2" '$1>=t && $2==p && ($3=="000" || $3>=400){n++} END{print n+0}' "$WATCH_LOG"
}

watch_max_time_since() { # epoch, port
  awk -v t="$1" -v p="$2" '$1>=t && $2==p && $4>m{m=$4} END{printf "%.2f", m+0}' "$WATCH_LOG"
}

# When the failures happened, relative to the start of the update, and what curl saw.
watch_failure_detail() { # epoch, port
  awk -v t="$1" -v p="$2" '$1>=t && $2==p && ($3=="000" || $3>=400){
      d=$1-t; if(n==0||d<a)a=d; if(d>b)b=d; n++
      msg=$3; for(i=5;i<=NF;i++) msg=msg " " $i; k[msg]++ }
    END{ if(n){ printf "at +%d..+%d s:", a, b; for(m in k) printf " [%s] x%d", m, k[m] } }' "$WATCH_LOG"
}

canary_cleanup() {
  [ -n "$WATCH_PID" ] && kill "$WATCH_PID" 2>/dev/null
  if [ -n "$GW_URL" ] && [ "$(current_weights)" != "90:10" ]; then
    echo "Restoring canary-split to 90:10"
    set_weights 90 10 || echo "Could not restore 90:10; run deploy.sh again." >&2
  fi
  rm -f "$WATCH_LOG" "$GW_JSON"
}

canary_steps() {
  echo
  echo "== D. Canary weight changes, new requests, on $AGW (steps: $CANARY_STEPS, then 90:10)"
  # Read the weights before changing anything; stop if the gateway does not look as expected.
  local before
  if ! gw_url_init || ! before="$(current_weights)"; then
    fail=$((fail + 1)); report FAIL D0 "Read canary-split weights (API $API_VERSION)" "web:canary" "error (see above)"
    GW_URL=""; return
  fi
  echo "   current weights: $before"
  trap on_exit EXIT
  watch_start
  local step web new t0 t1 fc fh want got
  for step in $CANARY_STEPS 90:10; do
    web="${step%%:*}" new="${step##*:}"
    t0="$(date +%s)"
    if ! set_weights "$web" "$new"; then
      fail=$((fail + 1)); report FAIL D1 "Set weights $step" "update succeeds" "az error"; continue
    fi
    t1="$(date +%s)"
    sleep "$SETTLE"
    fc="$(watch_failures_since "$t0" "$LISTENER_CANARY_PORT")" fh="$(watch_failures_since "$t0" "$LISTENER_HTTP_PORT")"
    if [ "$fc" -eq 0 ] && [ "$fh" -eq 0 ]; then
      pass=$((pass + 1)); report PASS D1 "No failed requests while setting $step" "0 on :$LISTENER_CANARY_PORT / :$LISTENER_HTTP_PORT" "update $((t1 - t0)) s, max $(watch_max_time_since "$t0" "$LISTENER_CANARY_PORT") s"
    else
      fail=$((fail + 1)); report FAIL D1 "No failed requests while setting $step" "0 on :$LISTENER_CANARY_PORT / :$LISTENER_HTTP_PORT" ":$LISTENER_CANARY_PORT $fc, :$LISTENER_HTTP_PORT $fh (update $((t1 - t0)) s)"
      [ "$fc" -gt 0 ] && echo "        :$LISTENER_CANARY_PORT $(watch_failure_detail "$t0" "$LISTENER_CANARY_PORT")"
      [ "$fh" -gt 0 ] && echo "        :$LISTENER_HTTP_PORT $(watch_failure_detail "$t0" "$LISTENER_HTTP_PORT")"
    fi
    want=$((N * web / (web + new)))
    expect_count D2 "Split after $step (srv-web)" srv-web \
      $(( want - N / 10 < 0 ? 0 : want - N / 10 )) $(( want + N / 10 > N ? N : want + N / 10 )) "$LISTENER_CANARY_PORT" /app/home
    # Requests between steps belong to the next step's window, so start a new log (kept if WATCH_KEEP is set).
    [ -n "${WATCH_KEEP:-}" ] && { echo "# step $step: update $t0..$t1"; cat "$WATCH_LOG"; } >> "$WATCH_KEEP"
    : > "$WATCH_LOG"
  done
  got="$(current_weights)"
  [ "$got" = "90:10" ] || { fail=$((fail + 1)); report FAIL D3 "Weights restored" "90:10" "$got"; }
}

# ---------- D. Canary weight changes, connections: in-flight requests and keep-alive connections (opt-in: INFLIGHT=1) ----------
# Adds a slow server (SLOW_DELAY_MS per request, default 3000) to each canary pool for the duration:
#   pool-web    += SLOW_WEB_IP    (a second IP on VM 1's NIC; its port 8080 is redirected to a temporary
#                                  srv-slow-web, 8095)
#   pool-canary += SLOW_CANARY_IP (a second IP on VM 2's NIC; its port 8080 is redirected to a temporary
#                                  srv-slow-canary, 8095)
# A pool member is an address only; the port comes from the pool's HTTP settings (hs-pool-web, 8080),
# so a second IP plus an iptables redirect is how a slow server gets into a pool on port 8080. The
# temporary servers leave srv-slow (ports 8120 / 8130) alone. pool-web is also the default pool of
# port 80, so port 80 is slow for half of its default requests meanwhile. Keep SLOW_DELAY_MS below the
# HTTP settings' request timeout (20 s), or the gateway times out regardless of the update.
# Then e2e-inflight.py sends 100 requests over 10 keep-alive connections (half of them take 3 s) while
# the weights change to 70:30 and back to 90:10. Everything is removed again at the end (also after a
# failure). Adding the IP configurations to the NICs did not disturb existing traffic (2026-11-30).
# Needs az login and python3.
SLOW_WEB_IP="${SLOW_WEB_IP:-192.168.1.20}"
SLOW_CANARY_IP="${SLOW_CANARY_IP:-192.168.1.21}"
VM1="${VM1:-agwdemo-backend}"
VM2="${VM2:-agwdemo-backend-canary}"
SLOW_IPCONFIG="${SLOW_IPCONFIG:-ipconfig-e2e-slow}"
SLOW_DELAY_MS="${SLOW_DELAY_MS:-3000}"
SLOW_PORT=8095   # the temporary slow servers' port on both VMs (unused by pools.conf / pools-canary.conf)
INFLIGHT_SETUP=""

vm_run() { # vm, script
  az vm run-command invoke -g "$RG" -n "$1" --command-id RunShellScript --scripts "$2" \
    --query "value[0].message" -o tsv 2>/dev/null
}

# True when a VM script printed the marker. (Not "vm_run | grep -q": with pipefail, grep -q exiting
# early can fail the pipeline even when the marker was found.)
vm_ok() { # vm, script, marker
  local out; out="$(vm_run "$1" "$2")"; [[ "$out" == *"$3"* ]]
}

# Adds (add) or removes (remove) the slow servers in pool-web / pool-canary of GW_JSON.
# Exits 3 when there is nothing to change.
slow_pools_json() { # file, add|remove
  python3 - "$1" "$2" "$SLOW_WEB_IP" "$SLOW_CANARY_IP" <<'PY'
import json, sys
path, mode, web_ip, canary_ip = sys.argv[1:5]
gw = json.load(open(path)); changed = False
pools = {x["name"]: x for x in gw["properties"]["backendAddressPools"]}
for name, ip in (("pool-web", web_ip), ("pool-canary", canary_ip)):
    addrs = pools[name]["properties"].setdefault("backendAddresses", [])
    has = any(a.get("ipAddress") == ip for a in addrs)
    if mode == "add" and not has:
        addrs.append({"ipAddress": ip}); changed = True
    if mode == "remove" and has:
        addrs[:] = [a for a in addrs if a.get("ipAddress") != ip]; changed = True
if not changed:
    sys.exit(3)
json.dump(gw, open(path, "w"))
PY
}

redirect_script() { # ip, to-port: add the IP to eth0 and redirect its port 8080 (idempotent)
  echo "ip addr add $1/24 dev eth0 2>/dev/null; \
iptables -t nat -C PREROUTING -d $1 -p tcp --dport 8080 -j REDIRECT --to-ports $2 2>/dev/null \
|| iptables -t nat -A PREROUTING -d $1 -p tcp --dport 8080 -j REDIRECT --to-ports $2; echo redirect-ok"
}

unredirect_script() { # ip, to-port
  echo "while iptables -t nat -C PREROUTING -d $1 -p tcp --dport 8080 -j REDIRECT --to-ports $2 2>/dev/null; \
do iptables -t nat -D PREROUTING -d $1 -p tcp --dport 8080 -j REDIRECT --to-ports $2; done; \
ip addr del $1/24 dev eth0 2>/dev/null; echo unredirect-ok"
}

slow_server_script() { # name: start a temporary slow server on SLOW_PORT (restart to pick up the delay)
  echo "printf 'SERVER_NAME=$1\nPORT=$SLOW_PORT\nSERVER_LABEL=\"Slow (${SLOW_DELAY_MS} ms, e2e.sh D)\"\nSERVER_COLOR=\"#b91c1c\"\nDELAY_MS=$SLOW_DELAY_MS\n' \
> /etc/agw-demo/$1.env && systemctl restart agw-srv@$1"
}

stop_slow_server_script() { # name
  echo "systemctl stop agw-srv@$1 2>/dev/null; rm -f /etc/agw-demo/$1.env"
}

inflight_setup() {
  INFLIGHT_SETUP=1   # from here on, on_exit tears everything down, also after a half-done setup
  local nic ip
  for nic_ip in "$VM1-nic:$SLOW_WEB_IP" "$VM2-nic:$SLOW_CANARY_IP"; do
    nic="${nic_ip%%:*}" ip="${nic_ip##*:}"
    az network nic ip-config show -g "$RG" --nic-name "$nic" -n "$SLOW_IPCONFIG" -o none 2>/dev/null \
      || az network nic ip-config create -g "$RG" --nic-name "$nic" -n "$SLOW_IPCONFIG" \
           --private-ip-address "$ip" -o none 2>/dev/null || { echo "   could not add $ip to $nic" >&2; return 1; }
  done
  vm_ok "$VM1" "$(slow_server_script srv-slow-web) && $(redirect_script "$SLOW_WEB_IP" "$SLOW_PORT")" redirect-ok \
    || { echo "   VM 1: could not start srv-slow-web or redirect $SLOW_WEB_IP:8080" >&2; return 1; }
  vm_ok "$VM2" "$(slow_server_script srv-slow-canary) && $(redirect_script "$SLOW_CANARY_IP" "$SLOW_PORT")" redirect-ok \
    || { echo "   VM 2: could not start srv-slow-canary or redirect $SLOW_CANARY_IP:8080" >&2; return 1; }
  gw_get || return 1
  slow_pools_json "$GW_JSON" add
  case $? in 0) gw_put || { echo "   could not add the slow servers to the pools" >&2; return 1; } ;; 3) ;; *) return 1 ;; esac
  # Wait until the health probe lets srv-slow take requests (the probe runs every 30 s).
  local _ i seen
  for _ in $(seq 1 18); do
    # Not probe(): its 10 s limit is shorter than a slow response.
    seen="$(for i in 1 2 3 4 5 6; do curl -s -o /dev/null -D - --max-time $((SLOW_DELAY_MS / 1000 + 10)) \
      -A "$DESKTOP_UA" "http://$AGW_PUBLIC_IP:$LISTENER_CANARY_PORT/app/home" | tr -d '\r'; done)"
    [[ "$seen" == *"x-backend-srv: srv-slow-"* ]] && return 0
    sleep 10
  done
  echo "   the slow servers did not answer on :$LISTENER_CANARY_PORT within 3 minutes" >&2
  return 1
}

inflight_teardown() {
  [ -n "$INFLIGHT_SETUP" ] || return 0
  local ok=1 nic
  echo "   removing the temporary slow servers"
  if gw_get; then
    slow_pools_json "$GW_JSON" remove; case $? in 0) gw_put || ok="" ;; 3) ;; *) ok="" ;; esac
  else ok=""; fi
  vm_ok "$VM1" "$(stop_slow_server_script srv-slow-web); $(unredirect_script "$SLOW_WEB_IP" "$SLOW_PORT")" unredirect-ok || ok=""
  vm_ok "$VM2" "$(stop_slow_server_script srv-slow-canary); $(unredirect_script "$SLOW_CANARY_IP" "$SLOW_PORT")" unredirect-ok || ok=""
  for nic in "$VM1-nic" "$VM2-nic"; do
    if az network nic ip-config show -g "$RG" --nic-name "$nic" -n "$SLOW_IPCONFIG" -o none 2>/dev/null; then
      az network nic ip-config delete -g "$RG" --nic-name "$nic" -n "$SLOW_IPCONFIG" -o none 2>/dev/null || ok=""
    fi
  done
  INFLIGHT_SETUP=""
  [ -n "$ok" ] || { echo "Could not remove everything; run deploy.sh again." >&2; return 1; }
}

inflight_check() {
  echo
  echo "== D. Canary weight changes, connections: in-flight requests and keep-alive connections (INFLIGHT=1)"
  local before log summary v
  if [ -z "$GW_URL" ] && ! gw_url_init; then
    fail=$((fail + 1)); report FAIL D0 "Read the gateway (API $API_VERSION)" "az login" "error (see above)"; return
  fi
  if ! before="$(current_weights)"; then
    fail=$((fail + 1)); report FAIL D0 "Read canary-split weights" "web:canary" "error (see above)"; GW_URL=""; return
  fi
  trap on_exit EXIT
  echo "   adding a slow server (${SLOW_DELAY_MS} ms) to pool-web and pool-canary; this takes a few minutes"
  if ! inflight_setup; then
    fail=$((fail + 1)); report FAIL D0 "Add slow servers to both canary pools" "slow servers answer on :$LISTENER_CANARY_PORT" "setup failed"
    inflight_teardown; return
  fi
  pass=$((pass + 1)); report PASS D0 "Add slow servers to both canary pools" "slow servers answer on :$LISTENER_CANARY_PORT" "ready (${SLOW_DELAY_MS} ms)"
  log="$(mktemp)"
  python3 "$HERE/e2e-inflight.py" --host "$AGW_PUBLIC_IP" --port "$LISTENER_CANARY_PORT" --timeout $((SLOW_DELAY_MS / 1000 + 15)) > "$log" 2>&1 &
  local cpid=$!
  sleep 2
  set_weights 70 30 || { fail=$((fail + 1)); report FAIL D0 "Set weights 70:30" "update succeeds" "az error"; }
  wait "$cpid"
  set_weights 90 10 || echo "Could not set 90:10 here; on_exit tries again." >&2
  [ -n "${WATCH_KEEP:-}" ] && { echo "# D: requests during the 70:30 update"; cat "$log"; } >> "$WATCH_KEEP"
  summary="$(grep '^SUMMARY' "$log")"; rm -f "$log"
  v() { printf '%s\n' "$summary" | tr ' ' '\n' | awk -F= -v k="$1" '$1==k{print $2}'; }
  if [ "$(v cut_inflight)" = "0" ]; then
    pass=$((pass + 1)); report PASS D4 "No in-flight request is cut by the update" "cut_inflight=0" "$summary"
  else
    fail=$((fail + 1)); report FAIL D4 "No in-flight request is cut by the update" "cut_inflight=0" "$summary"
  fi
  if [ "$(v timeout)" = "0" ] && [ "$(v error)" = "0" ]; then
    pass=$((pass + 1)); report PASS D5 "No timeout or 4xx/5xx during the update" "timeout=0 error=0" "ok=$(v ok)"
  else
    fail=$((fail + 1)); report FAIL D5 "No timeout or 4xx/5xx during the update" "timeout=0 error=0" "$summary"
  fi
  # How many idle connections were closed (the next request on them failed at once) and how many
  # responses ended with Connection: close depends on timing; on 2026-11-30 it was 5 and 5.
  observe=$((observe + 1)); report OBSERVE D6 "Idle keep-alive connections closed by the update" "(timing-dependent)" \
    "cut_idle=$(v cut_idle) close_after_response=$(v close_after_response)"
  if inflight_teardown; then
    pass=$((pass + 1)); report PASS D7 "Temporary slow servers removed" "pools, VMs, NICs as before" "removed"
  else
    fail=$((fail + 1)); report FAIL D7 "Temporary slow servers removed" "pools, VMs, NICs as before" "see above"
  fi
}

# ---------- E. Weighted pool selection with cookie affinity (opt-in: POOL_AFFINITY=1) ----------
# Learn (advanced load balancing, "How session affinity affects distribution"): with cookie-based affinity
# on, weighted pool selection issues an ApplicationGatewayPoolAffinity cookie, so a weight change moves new
# sessions only; a weight of 0 invalidates that pool's cookie and its clients are reassigned.
# E turns affinity on for hs-pool-web (the setting both canary-split pools use) for the duration and keeps
# client X on srv-web. At 10:90, X stays on srv-web (E2) while cookie-less requests go about 90% to
# srv-canary (E3). At 0:100, X is reassigned to srv-canary (E5; seen on 2026-12-01, when E2 used 0:100 and
# failed). Then it sets 90:10 and affinity off again, also after a failure (E4 checks both).
# Meanwhile port 80's default pool (pool-web, hs-pool-web) has affinity on as well. Needs az login, python3.
POOL_AFFINITY_SETUP=""

# Sets cookieBasedAffinity of hs-pool-web in a gateway JSON. Exits 3 when it already has that value.
affinity_json() { # file, Enabled|Disabled
  python3 - "$1" "$2" <<'PY'
import json, sys
path, value = sys.argv[1:3]
gw = json.load(open(path))
hs = next(h for h in gw["properties"]["backendHttpSettingsCollection"] if h["name"] == "hs-pool-web")
if hs["properties"].get("cookieBasedAffinity") == value:
    sys.exit(3)
hs["properties"]["cookieBasedAffinity"] = value
json.dump(gw, open(path, "w"))
PY
}

set_affinity() { # Enabled|Disabled
  gw_get || return 1
  affinity_json "$GW_JSON" "$1"
  case $? in 0) gw_put ;; 3) return 0 ;; *) return 1 ;; esac
}

current_affinity() {
  az rest --method get --url "$GW_URL" > "$GW_JSON" && python3 -c 'import json, sys
gw = json.load(open(sys.argv[1]))
print(next(h for h in gw["properties"]["backendHttpSettingsCollection"] if h["name"] == "hs-pool-web")["properties"].get("cookieBasedAffinity"))' "$GW_JSON"
}

pool_affinity_restore() {
  [ -n "$POOL_AFFINITY_SETUP" ] || return 0
  echo "   turning affinity off on hs-pool-web"
  set_affinity Disabled || { echo "Could not turn affinity off on hs-pool-web; run deploy.sh again." >&2; return 1; }
  POOL_AFFINITY_SETUP=""
}

pool_affinity_check() {
  echo
  echo "== E. Weighted pool selection with cookie affinity (POOL_AFFINITY=1)"
  local before jar tally srv _ names
  if [ -z "$GW_URL" ] && ! gw_url_init; then
    fail=$((fail + 1)); report FAIL E0 "Read the gateway (API $API_VERSION)" "az login" "error (see above)"; return
  fi
  if ! before="$(current_weights)" || [ "$before" != "90:10" ]; then
    fail=$((fail + 1)); report FAIL E0 "Canary weights before E" "90:10" "${before:-error}"; GW_URL=""; return
  fi
  trap on_exit EXIT
  POOL_AFFINITY_SETUP=1
  echo "   turning affinity on for hs-pool-web (both canary pools); this takes a few minutes"
  if ! set_affinity Enabled; then
    fail=$((fail + 1)); report FAIL E0 "Turn affinity on for hs-pool-web" "update succeeds" "az error"; pool_affinity_restore; return
  fi
  # Client X: a cookie jar that has reached srv-web. A miss (srv-canary) starts a new jar.
  jar="$(mktemp)"; srv=""
  for _ in $(seq 1 20); do
    : > "$jar"
    srv="$(probe "$LISTENER_CANARY_PORT" /app/home -c "$jar" -b "$jar")"
    [ "$srv" = "srv=srv-web" ] && break
  done
  if [ "$srv" != "srv=srv-web" ]; then
    fail=$((fail + 1)); report FAIL E0 "Client X reaches srv-web with affinity on" "srv=srv-web within 20 tries" "${srv:-none}"
    rm -f "$jar"; pool_affinity_restore; return
  fi
  pass=$((pass + 1)); report PASS E0 "Client X reaches srv-web with affinity on" "srv=srv-web" "ready"
  names="$(awk '(!/^#/ || /^#HttpOnly_/) && NF >= 7 {printf "%s%s", sep, $6; sep=" "}' "$jar")"
  observe=$((observe + 1)); report OBSERVE E1 "Cookies X got from :$LISTENER_CANARY_PORT with affinity on" "(names)" "${names:-none}"
  # A weight change that keeps pool-web above 0: X's pool cookie still holds.
  set_weights 10 90 || { fail=$((fail + 1)); report FAIL E2 "Set weights 10:90" "update succeeds" "az error"; }
  tally="$(for _ in $(seq 1 "$N"); do probe "$LISTENER_CANARY_PORT" /app/home -c "$jar" -b "$jar"; done | sort | uniq -c | awk '{printf "%s%s:%d", sep, $2, $1; sep=" "}')"
  if [ "$tally" = "srv=srv-web:$N" ]; then
    pass=$((pass + 1)); report PASS E2 "After 10:90, X (cookie) stays on srv-web" "srv=srv-web:$N" "$tally"
  else
    fail=$((fail + 1)); report FAIL E2 "After 10:90, X (cookie) stays on srv-web" "srv=srv-web:$N" "$tally"
  fi
  # New sessions follow the new weights; accept 80%-97% like C2.
  expect_count E3 "After 10:90, no cookie: about 90% srv-canary" srv-canary $((N * 80 / 100)) $((N * 97 / 100)) "$LISTENER_CANARY_PORT" /app/home
  # Weight 0 invalidates pool-web's cookie, so X is reassigned to the remaining pool.
  set_weights 0 100 || { fail=$((fail + 1)); report FAIL E5 "Set weights 0:100" "update succeeds" "az error"; }
  tally="$(for _ in $(seq 1 "$N"); do probe "$LISTENER_CANARY_PORT" /app/home -c "$jar" -b "$jar"; done | sort | uniq -c | awk '{printf "%s%s:%d", sep, $2, $1; sep=" "}')"
  if [ "$tally" = "srv=srv-canary:$N" ]; then
    pass=$((pass + 1)); report PASS E5 "After 0:100, X (cookie) moves to srv-canary" "srv=srv-canary:$N" "$tally"
  else
    fail=$((fail + 1)); report FAIL E5 "After 0:100, X (cookie) moves to srv-canary" "srv=srv-canary:$N" "$tally"
  fi
  rm -f "$jar"
  set_weights 90 10 || echo "Could not set 90:10 here; on_exit tries again." >&2
  pool_affinity_restore
  local w a; w="$(current_weights)"; a="$(current_affinity)"
  if [ "$w" = "90:10" ] && [ "$a" = "Disabled" ]; then
    pass=$((pass + 1)); report PASS E4 "Weights and affinity restored" "90:10, Disabled" "$w, $a"
  else
    fail=$((fail + 1)); report FAIL E4 "Weights and affinity restored" "90:10, Disabled" "$w, $a"
  fi
}

# ---------- F. Regex condition options ignoreCase / negate (opt-in: MATCHER=1) ----------
# The demo's regex conditions leave out ignoreCase and negate, and the gateway fills in ignoreCase: true and
# negate: false (#149). F adds four temporary rules to advancedRoutingMap1 (port 80), each limited to its own
# path, and removes them at the end, also after a failure. A match goes to pool-api-v2 (srv-api-v2); no match
# falls to the default pool (srv-web). The SDK does not say whether a missing header or query name matches a
# negated condition; F2d and F4c send requests without them (both matched on 2026-12-01, #152).
# Needs az login and python3.
MATCHER_SETUP=""

# Adds or removes F's condition sets and rules in a gateway JSON.
# Exits 3 when there is nothing to remove, 4 when adding and some F items are already there.
matcher_json() { # file, add|remove
  python3 - "$1" "$2" <<'PY'
import json, sys
path, mode = sys.argv[1:3]
gw = json.load(open(path)); p = gw["properties"]
gw_id = gw["id"]
amap = next(m for m in p["advancedRoutingMaps"] if m["name"] == "advancedRoutingMap1")
rules = amap["properties"]["advancedRoutingRules"]
sets = p["advancedRoutingConditionSets"]
# name, priority, path, condition type, property name, matcher options
items = [
    ("g-case",  1, "^/g-case$",  "Header",      "X-G", {"ignoreCase": False}),
    ("g-neg",   2, "^/g-neg$",   "Header",      "X-G", {"negate": True}),
    ("g-negcs", 3, "^/g-negcs$", "Header",      "X-G", {"negate": True, "ignoreCase": False}),
    ("g-negq",  4, "^/g-negq$",  "QueryString", "g",   {"negate": True}),
]
names = {n for n, *_ in items}
found = [r["name"] for r in rules if r["name"] in names] + [s["name"] for s in sets if s["name"][3:] in names and s["name"].startswith("cs-")]
if mode == "remove":
    if not found:
        sys.exit(3)
    amap["properties"]["advancedRoutingRules"] = [r for r in rules if r["name"] not in names]
    p["advancedRoutingConditionSets"] = [s for s in sets if not (s["name"].startswith("cs-") and s["name"][3:] in names)]
else:
    if found:
        print("already on the gateway: " + ", ".join(found), file=sys.stderr)
        sys.exit(4)
    for name, prio, path_re, ctype, pname, opts in items:
        sets.append({"name": f"cs-{name}", "properties": {"routingConditions": [
            {"conditionType": "Path", "propertyValueMatcher": {"pattern": path_re}},
            {"conditionType": ctype, "propertyName": pname, "propertyValueMatcher": {"pattern": "^abc$", **opts}},
        ]}})
        rules.append({"name": name, "properties": {
            "priority": prio,
            "advancedRoutingConditionSet": {"id": f"{gw_id}/advancedRoutingConditionSets/cs-{name}"},
            "backendAddressPool": {"id": f"{gw_id}/backendAddressPools/pool-api-v2"},
            "backendHttpSettings": {"id": f"{gw_id}/backendHttpSettingsCollection/hs-pool-api-v2"},
        }})
json.dump(gw, open(path, "w"))
PY
}

# Prints the F items left on the gateway (empty when none).
matcher_left() {
  az rest --method get --url "$GW_URL" > "$GW_JSON" || { echo "error"; return 1; }
  python3 -c 'import json, sys
p = json.load(open(sys.argv[1]))["properties"]
names = {"g-case", "g-neg", "g-negcs", "g-negq"}
amap = next(m for m in p["advancedRoutingMaps"] if m["name"] == "advancedRoutingMap1")
left = [r["name"] for r in amap["properties"]["advancedRoutingRules"] if r["name"] in names]
left += [s["name"] for s in p["advancedRoutingConditionSets"] if s["name"].startswith("cs-") and s["name"][3:] in names]
print(" ".join(left))' "$GW_JSON"
}

matcher_restore() {
  [ -n "$MATCHER_SETUP" ] || return 0
  echo "   removing F's temporary rules and condition sets"
  gw_get || { echo "Could not read the gateway to remove F's rules; run deploy.sh again." >&2; return 1; }
  matcher_json "$GW_JSON" remove
  case $? in
    0) gw_put || { echo "Could not remove F's rules; run deploy.sh again." >&2; return 1; } ;;
    3) ;;
    *) echo "Could not remove F's rules; run deploy.sh again." >&2; return 1 ;;
  esac
  MATCHER_SETUP=""
}

matcher_check() {
  echo
  echo "== F. Regex condition options ignoreCase / negate (MATCHER=1)"
  if [ -z "$GW_URL" ] && ! gw_url_init; then
    fail=$((fail + 1)); report FAIL F0 "Read the gateway (API $API_VERSION)" "az login" "error (see above)"; return
  fi
  if ! gw_get; then
    fail=$((fail + 1)); report FAIL F0 "Read the gateway (API $API_VERSION)" "GET succeeds" "error (see above)"; return
  fi
  if ! matcher_json "$GW_JSON" add; then
    fail=$((fail + 1)); report FAIL F0 "Add F's temporary rules" "none there before" "left from an earlier run? run deploy.sh"; return
  fi
  trap on_exit EXIT
  MATCHER_SETUP=1
  echo "   adding four temporary rules to advancedRoutingMap1; this takes a few minutes"
  if ! gw_put; then
    fail=$((fail + 1)); report FAIL F0 "Add F's temporary rules" "update succeeds" "az error"; matcher_restore; return
  fi
  pass=$((pass + 1)); report PASS F0 "Add F's temporary rules" "update succeeds" "added"
  # srv=srv-api-v2: the condition matched; srv=srv-web: it did not. Seen on the real gateway on 2026-12-01:
  # ignoreCase: false compares case-sensitively; negate: true matches when the pattern does not, and also when
  # the header or query name is missing; negate applies after ignoreCase (ABC is negated only with ignoreCase).
  expect  F1a "ignoreCase false: X-G abc"            srv=srv-api-v2 "$LISTENER_HTTP_PORT" /g-case         -H "X-G: abc"
  expect  F1b "ignoreCase false: X-G ABC"            srv=srv-web    "$LISTENER_HTTP_PORT" /g-case         -H "X-G: ABC"
  expect  F2a "negate: X-G xyz"                      srv=srv-api-v2 "$LISTENER_HTTP_PORT" /g-neg          -H "X-G: xyz"
  expect  F2b "negate: X-G abc"                      srv=srv-web    "$LISTENER_HTTP_PORT" /g-neg          -H "X-G: abc"
  expect  F2c "negate: X-G ABC (ignoreCase default)" srv=srv-web    "$LISTENER_HTTP_PORT" /g-neg          -H "X-G: ABC"
  expect  F2d "negate: no X-G header"                srv=srv-api-v2 "$LISTENER_HTTP_PORT" /g-neg
  expect  F3a "negate + ignoreCase false: X-G ABC"   srv=srv-api-v2 "$LISTENER_HTTP_PORT" /g-negcs        -H "X-G: ABC"
  expect  F3b "negate + ignoreCase false: X-G abc"   srv=srv-web    "$LISTENER_HTTP_PORT" /g-negcs        -H "X-G: abc"
  expect  F4a "negate query: g=xyz"                  srv=srv-api-v2 "$LISTENER_HTTP_PORT" "/g-negq?g=xyz"
  expect  F4b "negate query: g=abc"                  srv=srv-web    "$LISTENER_HTTP_PORT" "/g-negq?g=abc"
  expect  F4c "negate query: no g"                   srv=srv-api-v2 "$LISTENER_HTTP_PORT" /g-negq
  matcher_restore
  local left; left="$(matcher_left)"
  if [ -z "$left" ]; then
    pass=$((pass + 1)); report PASS F9 "F's temporary rules removed" "none left" "none left"
  else
    fail=$((fail + 1)); report FAIL F9 "F's temporary rules removed" "none left" "$left"
  fi
}

# One EXIT handler for D, E and F: remove D's temporary servers, turn E's affinity off, remove F's rules,
# stop D's monitor, set 90:10 again.
on_exit() {
  inflight_teardown
  pool_affinity_restore
  matcher_restore
  canary_cleanup
}

echo "== A. Advanced rule matching (listener-http, port $LISTENER_HTTP_PORT, unless noted)"
# Confirmed on the real gateway on 2026-11-30 unless marked OBSERVE.
expect  A1  "Partner + Tenant: lower priority value wins"   srv=srv-partner "$LISTENER_HTTP_PORT" /app/home -H "X-Partner-Id: fabrikam" -H "X-Tenant-Id: customer-1"
expect  A1b "Tenant + Mobile UA: tenant (20) beats mobile (60)" srv=srv-tenant "$LISTENER_HTTP_PORT" /app/home -H "X-Tenant-Id: customer-1" -A "$IPHONE_UA"
expect  A2  "Header name is case-insensitive"               srv=srv-partner "$LISTENER_HTTP_PORT" /api/orders -H "x-partner-id: fabrikam"
expect  A3  "Value list is case-sensitive (Fabrikam)"       srv=srv-web     "$LISTENER_HTTP_PORT" /api/orders -H "X-Partner-Id: Fabrikam"
expect  A3b "Flag value NEW is not new (:$LISTENER_FLAG_PORT)"             srv=srv-flag-off "$LISTENER_FLAG_PORT" / -H "X-Feature: NEW"
expect  A3c "Flag value New is not new (:$LISTENER_FLAG_PORT)"             srv=srv-flag-off "$LISTENER_FLAG_PORT" / -H "X-Feature: New"
expect  A3d "Flag header name x-feature (:$LISTENER_FLAG_PORT)"            srv=srv-flag-on  "$LISTENER_FLAG_PORT" / -H "x-feature: new"
expect  A4  "Duplicate header: other, then fabrikam"        srv=srv-partner "$LISTENER_HTTP_PORT" /api/orders -H "X-Partner-Id: other" -H "X-Partner-Id: fabrikam"
expect  A4b "Duplicate header: fabrikam, then other"        srv=srv-partner "$LISTENER_HTTP_PORT" /api/orders -H "X-Partner-Id: fabrikam" -H "X-Partner-Id: other"
expect  A4c "Comma-joined value 'other, fabrikam' no match" srv=srv-web     "$LISTENER_HTTP_PORT" /api/orders -H "X-Partner-Id: other, fabrikam"
expect  A5  "Spaces around the value are trimmed (' 2 ')"   srv=srv-api-v2  "$LISTENER_HTTP_PORT" /api/orders -H "X-Api-Version:  2 "
expect  A6  "Tenant path /app (no slash)"                   srv=srv-tenant "$LISTENER_HTTP_PORT" /app      -H "X-Tenant-Id: customer-1"
expect  A6b "Tenant path /app/"                             srv=srv-tenant "$LISTENER_HTTP_PORT" /app/     -H "X-Tenant-Id: customer-1"
expect  A6c "Tenant path /application does not match"       srv=srv-web    "$LISTENER_HTTP_PORT" /application -H "X-Tenant-Id: customer-1"
# Regex conditions ignore case: the gateway defaults propertyValueMatcher.ignoreCase to true (#149).
expect  A6d "Path regex ignores case: /APP/home"            srv=srv-tenant "$LISTENER_HTTP_PORT" /APP/home -H "X-Tenant-Id: customer-1"
expect  A6e "Tenant id customer-1x does not match"          srv=srv-web    "$LISTENER_HTTP_PORT" /app/home -H "X-Tenant-Id: customer-1x"
expect  A6f "Header regex ignores case: CUSTOMER-1"         srv=srv-tenant "$LISTENER_HTTP_PORT" /app/home -H "X-Tenant-Id: CUSTOMER-1"
expect  A6g "Header regex ignores case: UA (IPHONE)"        srv=srv-mobile "$LISTENER_HTTP_PORT" /app/home -A "Mozilla/5.0 (IPHONE)"
expect  A7  "Dot segments /app/../ are blocked by WAF"      code=403       "$LISTENER_HTTP_PORT" /app/../api/orders -H "X-Api-Version: 2"
expect  A7b "Dot segment /api/./orders is normalized"       srv=srv-api-v2 "$LISTENER_HTTP_PORT" /api/./orders -H "X-Api-Version: 2"
expect  A8  "Query value is case-sensitive (SUMMER)"        srv=srv-web    "$LISTENER_HTTP_PORT" "/landing?campaign=SUMMER"
expect  A8b "Query name is case-sensitive (Campaign)"       srv=srv-web    "$LISTENER_HTTP_PORT" "/landing?Campaign=summer"
expect  A8c "Duplicate query name: any value matches"       "loc=https://www.contoso.com/campaign?campaign=x&campaign=summer" "$LISTENER_HTTP_PORT" "/landing?campaign=x&campaign=summer"
expect  A8d "Encoded query value is decoded (sum%6Der)"     "loc=https://www.contoso.com/campaign?campaign=sum%6Der" "$LISTENER_HTTP_PORT" "/landing?campaign=sum%6Der"
expect  A9  "Campaign redirect keeps the query string"      "loc=https://www.contoso.com/campaign?campaign=summer&utm=mail" "$LISTENER_HTTP_PORT" "/landing?campaign=summer&utm=mail"
# -d '': a POST without a body is blocked by WAF (README, Notes).
expect  A10 "POST matches API v2"                           srv=srv-api-v2 "$LISTENER_HTTP_PORT" /api/orders/1001 -d '' -H "X-Api-Version: 2"
expect  A10b "HEAD matches API v2"                          srv=srv-api-v2 "$LISTENER_HTTP_PORT" /api/orders/1001 -I -H "X-Api-Version: 2"

echo
echo "== B. WAF on every listener (User-Agent rule BlockDemoUA)"
for port in "$LISTENER_HTTP_PORT" "$LISTENER_CANARY_PORT" "$LISTENER_PRIORITY_PORT" "$LISTENER_FLAG_PORT" \
  "$LISTENER_RR_PORT" "$LISTENER_RR_SLOW_PORT" "$LISTENER_LC_PORT" "$LISTENER_AFFINITY_PORT"; do
  expect "B1" "WAF blocks agw-block-demo on :$port" code=403 "$port" /app/home -A agw-block-demo
done

echo
echo "== C. Pool selection counts ($N requests each)"
expect_count C1 "Priority (:$LISTENER_PRIORITY_PORT): all to srv-primary" srv-primary "$N" "$N" "$LISTENER_PRIORITY_PORT" /app/home
# 90:10 split: accept 80%-97% on srv-web so a fair run does not fail by chance.
expect_count C2 "Canary (:$LISTENER_CANARY_PORT): about 90% srv-web" srv-web $((N * 80 / 100)) $((N * 97 / 100)) "$LISTENER_CANARY_PORT" /app/home

# Port 8140: cookie-based affinity on hs-8084 (#144). Without a cookie Round Robin spreads the requests;
# with the cookie the gateway set (kept in a cookie jar), every request reaches the same server.
affinity_tally() { # curl args... -> "srv=a:N srv=b:M"
  for _ in $(seq 1 "$N"); do probe "$LISTENER_AFFINITY_PORT" /app/home "$@"; done | sort | uniq -c | sort -rn \
    | awk '{printf "%s%s:%d", sep, $2, $1; sep=" "}'
}
tally="$(affinity_tally)"
if [[ "$tally" == *"srv=srv-aff-a:"* && "$tally" == *"srv=srv-aff-b:"* ]]; then
  pass=$((pass + 1)); report PASS C3 "Affinity (:$LISTENER_AFFINITY_PORT) without a cookie: both servers" "srv-aff-a and srv-aff-b" "$tally"
else
  fail=$((fail + 1)); report FAIL C3 "Affinity (:$LISTENER_AFFINITY_PORT) without a cookie: both servers" "srv-aff-a and srv-aff-b" "$tally"
fi
jar="$(mktemp)"
tally="$(affinity_tally -c "$jar" -b "$jar")"
if [ "$(printf '%s\n' "$tally" | tr ' ' '\n' | grep -c '^srv=srv-aff-')" = 1 ]; then
  pass=$((pass + 1)); report PASS C4 "Affinity (:$LISTENER_AFFINITY_PORT) with the cookie: one server" "one of srv-aff-a / srv-aff-b" "$tally"
else
  fail=$((fail + 1)); report FAIL C4 "Affinity (:$LISTENER_AFFINITY_PORT) with the cookie: one server" "one of srv-aff-a / srv-aff-b" "$tally"
fi
rm -f "$jar"
# The cookies the gateway sets (name and attributes, values left out).
cookies="$(curl -s -o /dev/null -D - --max-time 10 -A "$DESKTOP_UA" "http://$AGW_PUBLIC_IP:$LISTENER_AFFINITY_PORT/app/home" | tr -d '\r' \
  | awk -F': ' 'tolower($1)=="set-cookie"{split($2, a, "="); rest=$2; sub(/^[^;]*;? ?/, "", rest); printf "%s%s[%s]", sep, a[1], rest; sep=" "}')"
observe=$((observe + 1)); report OBSERVE C5 "Affinity (:$LISTENER_AFFINITY_PORT): Set-Cookie names" "(attributes)" "${cookies:-none}"

if [ -n "${CANARY_STEPS:-}" ]; then
  canary_steps
fi
if [ "${INFLIGHT:-}" = 1 ]; then
  inflight_check
fi
if [ "${POOL_AFFINITY:-}" = 1 ]; then
  pool_affinity_check
fi
if [ "${MATCHER:-}" = 1 ]; then
  matcher_check
fi

echo
echo "PASS $pass  FAIL $fail  OBSERVE $observe"
[ "$fail" -eq 0 ]

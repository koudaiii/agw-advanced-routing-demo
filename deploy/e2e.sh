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
#   FRONTEND=<gateway IP> ./e2e.sh            # N (pool selection count) defaults to 100
#   FRONTEND=<gateway IP> N=200 ./e2e.sh
#   FRONTEND=<gateway IP> CANARY_STEPS="70:30 50:50 0:100" ./e2e.sh   # also D: change the canary weights live
# D changes the gateway (and sets 90:10 again at the end) through az rest; it needs az login and python3.
# RG and AGW default to rg-agw-advrouting-demo / agwdemo-agw (deploy.sh defaults).
# Exit code: 0 when no check failed, 1 otherwise.
set -uo pipefail
: "${FRONTEND:?Set FRONTEND to the gateway public IP or host name (no port)}"
N="${N:-100}"
DESKTOP_UA="Mozilla/5.0 (Windows NT 10.0; Win64; x64) Edge/131.0"
IPHONE_UA="Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X)"
pass=0 fail=0 observe=0

# Sends one request and prints the result as "srv=<name>", "loc=<Location>", or "code=<HTTP code>".
probe() { # port, path, curl args...
  local port="$1" path="$2"; shift 2
  local out code srv loc
  out="$(curl -s -o /dev/null -D - --max-time 10 --path-as-is -A "$DESKTOP_UA" "$@" "http://$FRONTEND:$port$path")"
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

# ---------- D. Canary weight changes without downtime (opt-in: CANARY_STEPS) ----------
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
    # GET also returns a single backendAddressPool / backendHttpSettings on rules that use
    # backendAddressPoolsAndSettings, and PUT rejects both forms together
    # (ApplicationGatewayRuleCannotReferenceMultiplePoolForms). Drop the single form on those rules.
    rules = [r for m in gw["properties"].get("advancedRoutingMaps", [])
             for r in m["properties"].get("advancedRoutingRules", [])]
    rules += gw["properties"].get("requestRoutingRules", [])
    for r in rules:
        rp = r.get("properties", {})
        if rp.get("backendAddressPoolsAndSettings"):
            rp.pop("backendAddressPool", None)
            rp.pop("backendHttpSettings", None)
    json.dump(gw, open(path, "w"))
print(":".join(str(p.get("weight")) for p in pools))
PY
}

current_weights() {
  az rest --method get --url "$GW_URL" > "$GW_JSON" && canary_weights_json "$GW_JSON"
}

set_weights() { # web, canary
  local state etag
  az rest --method get --url "$GW_URL" > "$GW_JSON" || return 1
  etag="$(python3 -c 'import json, sys; print(json.load(open(sys.argv[1]))["etag"])' "$GW_JSON")" || return 1
  canary_weights_json "$GW_JSON" "$1" "$2" > /dev/null || return 1
  # If-Match: if anything else updated the gateway after our GET, the PUT fails with 412
  # (PreconditionFailedEtagMismatch) instead of overwriting that change. Checked on 2026-11-30.
  if ! az rest --method put --url "$GW_URL" --headers "If-Match=$etag" --body "@$GW_JSON" -o none; then
    echo "PUT refused. If the error is PreconditionFailed, the gateway changed after the GET (another" >&2
    echo "update ran at the same time); nothing was overwritten. Run D again when it is idle." >&2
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

watch_start() {
  WATCH_LOG="$(mktemp)"
  (
    while :; do
      for port in 8080 80; do
        # Fields: epoch port code seconds [curl error message]
        line="$(curl -s -o /dev/null --max-time 5 -A "$DESKTOP_UA" \
          -w "%{http_code} %{time_total} %{errormsg}" "http://$FRONTEND:$port/app/home" 2>/dev/null)"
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
  echo "== D. Canary weight changes on $AGW (steps: $CANARY_STEPS, then 90:10)"
  # Read the weights before changing anything; stop if the gateway does not look as expected.
  local before
  if ! gw_url_init || ! before="$(current_weights)"; then
    fail=$((fail + 1)); report FAIL D0 "Read canary-split weights (API $API_VERSION)" "web:canary" "error (see above)"
    GW_URL=""; return
  fi
  echo "   current weights: $before"
  trap canary_cleanup EXIT
  watch_start
  local step web new t0 t1 f8080 f80 want got
  for step in $CANARY_STEPS 90:10; do
    web="${step%%:*}" new="${step##*:}"
    t0="$(date +%s)"
    if ! set_weights "$web" "$new"; then
      fail=$((fail + 1)); report FAIL D1 "Set weights $step" "update succeeds" "az error"; continue
    fi
    t1="$(date +%s)"
    sleep "$SETTLE"
    f8080="$(watch_failures_since "$t0" 8080)" f80="$(watch_failures_since "$t0" 80)"
    if [ "$f8080" -eq 0 ] && [ "$f80" -eq 0 ]; then
      pass=$((pass + 1)); report PASS D1 "No failed requests while setting $step" "0 on :8080 / :80" "update $((t1 - t0)) s, max $(watch_max_time_since "$t0" 8080) s"
    else
      fail=$((fail + 1)); report FAIL D1 "No failed requests while setting $step" "0 on :8080 / :80" ":8080 $f8080, :80 $f80 (update $((t1 - t0)) s)"
      [ "$f8080" -gt 0 ] && echo "        :8080 $(watch_failure_detail "$t0" 8080)"
      [ "$f80" -gt 0 ] && echo "        :80 $(watch_failure_detail "$t0" 80)"
    fi
    want=$((N * web / (web + new)))
    expect_count D2 "Split after $step (srv-web)" srv-web \
      $(( want - N / 10 < 0 ? 0 : want - N / 10 )) $(( want + N / 10 > N ? N : want + N / 10 )) 8080 /app/home
    # Requests between steps belong to the next step's window, so start a new log (kept if WATCH_KEEP is set).
    [ -n "${WATCH_KEEP:-}" ] && { echo "# step $step: update $t0..$t1"; cat "$WATCH_LOG"; } >> "$WATCH_KEEP"
    : > "$WATCH_LOG"
  done
  got="$(current_weights)"
  [ "$got" = "90:10" ] || { fail=$((fail + 1)); report FAIL D3 "Weights restored" "90:10" "$got"; }
}

echo "== A. Advanced rule matching (port 80 unless noted)"
# Confirmed on the real gateway on 2026-11-30 unless marked OBSERVE.
expect  A1  "Partner + Tenant: lower priority value wins"   srv=srv-partner 80 /app/home -H "X-Partner-Id: fabrikam" -H "X-Tenant-Id: customer-1"
expect  A1b "Tenant + Mobile UA: tenant (20) beats mobile (60)" srv=srv-tenant 80 /app/home -H "X-Tenant-Id: customer-1" -A "$IPHONE_UA"
expect  A2  "Header name is case-insensitive"               srv=srv-partner 80 /api/orders -H "x-partner-id: fabrikam"
expect  A3  "Value list is case-sensitive (Fabrikam)"       srv=srv-web     80 /api/orders -H "X-Partner-Id: Fabrikam"
expect  A3b "Flag value NEW is not new (:8100)"             srv=srv-flag-off 8100 / -H "X-Feature: NEW"
expect  A3c "Flag value New is not new (:8100)"             srv=srv-flag-off 8100 / -H "X-Feature: New"
expect  A3d "Flag header name x-feature (:8100)"            srv=srv-flag-on  8100 / -H "x-feature: new"
expect  A4  "Duplicate header: other, then fabrikam"        srv=srv-partner 80 /api/orders -H "X-Partner-Id: other" -H "X-Partner-Id: fabrikam"
expect  A4b "Duplicate header: fabrikam, then other"        srv=srv-partner 80 /api/orders -H "X-Partner-Id: fabrikam" -H "X-Partner-Id: other"
expect  A4c "Comma-joined value 'other, fabrikam' no match" srv=srv-web     80 /api/orders -H "X-Partner-Id: other, fabrikam"
expect  A5  "Spaces around the value are trimmed (' 2 ')"   srv=srv-api-v2  80 /api/orders -H "X-Api-Version:  2 "
expect  A6  "Tenant path /app (no slash)"                   srv=srv-tenant 80 /app      -H "X-Tenant-Id: customer-1"
expect  A6b "Tenant path /app/"                             srv=srv-tenant 80 /app/     -H "X-Tenant-Id: customer-1"
expect  A6c "Tenant path /application does not match"       srv=srv-web    80 /application -H "X-Tenant-Id: customer-1"
# Regex conditions ignore case: the gateway defaults propertyValueMatcher.ignoreCase to true (#149).
expect  A6d "Path regex ignores case: /APP/home"            srv=srv-tenant 80 /APP/home -H "X-Tenant-Id: customer-1"
expect  A6e "Tenant id customer-1x does not match"          srv=srv-web    80 /app/home -H "X-Tenant-Id: customer-1x"
expect  A6f "Header regex ignores case: CUSTOMER-1"         srv=srv-tenant 80 /app/home -H "X-Tenant-Id: CUSTOMER-1"
expect  A6g "Header regex ignores case: UA (IPHONE)"        srv=srv-mobile 80 /app/home -A "Mozilla/5.0 (IPHONE)"
expect  A7  "Dot segments /app/../ are blocked by WAF"      code=403       80 /app/../api/orders -H "X-Api-Version: 2"
expect  A7b "Dot segment /api/./orders is normalized"       srv=srv-api-v2 80 /api/./orders -H "X-Api-Version: 2"
expect  A8  "Query value is case-sensitive (SUMMER)"        srv=srv-web    80 "/landing?campaign=SUMMER"
expect  A8b "Query name is case-sensitive (Campaign)"       srv=srv-web    80 "/landing?Campaign=summer"
expect  A8c "Duplicate query name: any value matches"       "loc=https://www.contoso.com/campaign?campaign=x&campaign=summer" 80 "/landing?campaign=x&campaign=summer"
expect  A8d "Encoded query value is decoded (sum%6Der)"     "loc=https://www.contoso.com/campaign?campaign=sum%6Der" 80 "/landing?campaign=sum%6Der"
expect  A9  "Campaign redirect keeps the query string"      "loc=https://www.contoso.com/campaign?campaign=summer&utm=mail" 80 "/landing?campaign=summer&utm=mail"
# -d '': a POST without a body is blocked by WAF (README, Notes).
expect  A10 "POST matches API v2"                           srv=srv-api-v2 80 /api/orders/1001 -d '' -H "X-Api-Version: 2"
expect  A10b "HEAD matches API v2"                          srv=srv-api-v2 80 /api/orders/1001 -I -H "X-Api-Version: 2"

echo
echo "== B. WAF on every listener (User-Agent rule BlockDemoUA)"
for port in 80 8080 8090 8100 8110 8120 8130; do
  expect "B1" "WAF blocks agw-block-demo on :$port" code=403 "$port" /app/home -A agw-block-demo
done

echo
echo "== C. Pool selection counts ($N requests each)"
expect_count C1 "Priority (:8090): all to srv-primary" srv-primary "$N" "$N" 8090 /app/home
# 90:10 split: accept 80%-97% on srv-web so a fair run does not fail by chance.
expect_count C2 "Canary (:8080): about 90% srv-web" srv-web $((N * 80 / 100)) $((N * 97 / 100)) 8080 /app/home

if [ -n "${CANARY_STEPS:-}" ]; then
  canary_steps
fi

echo
echo "PASS $pass  FAIL $fail  OBSERVE $observe"
[ "$fail" -eq 0 ]

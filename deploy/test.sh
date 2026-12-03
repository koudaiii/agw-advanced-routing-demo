#!/usr/bin/env bash
# Sends the simulator's demo scenarios to the real gateway and prints which server answered.
set -uo pipefail
: "${AGW_PUBLIC_IP:?Set AGW_PUBLIC_IP to the Application Gateway public IP address, without a port (deploy.sh prints it at the end)}"
case "$AGW_PUBLIC_IP" in *:*)
  echo "AGW_PUBLIC_IP takes the IP address only ($AGW_PUBLIC_IP has a port); the scripts take the port from the listener (LISTENER_<NAME>_PORT in listeners.sh)" >&2
  exit 2 ;;
esac
source "$(dirname "$0")/listeners.sh"
IP="$AGW_PUBLIC_IP"
B="http://$IP:$LISTENER_HTTP_PORT"
DESKTOP_UA="Mozilla/5.0 (Windows NT 10.0; Win64; x64) Edge/131.0"
IPHONE_UA="Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X)"

run() { # label, curl args...
  local label="$1"; shift
  local out
  out="$(curl -s -o /dev/null -D - --max-time 10 "$@")"
  local code srv loc
  code="$(printf '%s' "$out" | head -1 | awk '{print $2}')"
  srv="$(printf '%s' "$out" | tr -d '\r' | awk -F': ' 'tolower($1)=="x-backend-srv"{print $2}')"
  loc="$(printf '%s' "$out" | tr -d '\r' | awk -F': ' 'tolower($1)=="location"{print $2}')"
  local target="$srv"
  if [ -z "$target" ] && [ -n "$loc" ]; then target="redirect -> $loc"; fi
  printf '%-22s HTTP %-4s %s\n' "$label" "${code:-ERR}" "$target"
}

run "Default"          -A "$DESKTOP_UA" "$B/app/home"
run "Tenant"           -A "$DESKTOP_UA" -H "X-Tenant-Id: customer-1024" "$B/app/dashboard"
run "Partner"          -H "X-Partner-Id: fabrikam" "$B/api/orders"
run "API v2"           -H "X-Api-Version: 2.0" "$B/api/orders/1001"
run "Encoded path"     -H "X-Api-Version: 2" "$B/api%2Forders"
run "Canary (:$LISTENER_CANARY_PORT 90:10)" -A "$DESKTOP_UA" "http://$IP:$LISTENER_CANARY_PORT/app/home"
run "Campaign"         -A "$DESKTOP_UA" "$B/landing?campaign=summer&utm=mail"
run "Feature flag off" -A "$DESKTOP_UA" "http://$IP:$LISTENER_FLAG_PORT/"
run "Feature flag on"  -A "$DESKTOP_UA" -H "X-Feature: new" "http://$IP:$LISTENER_FLAG_PORT/"
run "Mobile"           -A "$IPHONE_UA" "$B/app/home"
run "WAF block (UA)" -A "agw-block-demo" "$B/app/home"
run "Round Robin (:$LISTENER_RR_PORT)" -A "$DESKTOP_UA" "http://$IP:$LISTENER_RR_PORT/app/home"
run "RR slow (:$LISTENER_RR_SLOW_PORT)"      -A "$DESKTOP_UA" "http://$IP:$LISTENER_RR_SLOW_PORT/app/home"
run "Least conn (:$LISTENER_LC_PORT)"   -A "$DESKTOP_UA" "http://$IP:$LISTENER_LC_PORT/app/home"
run "Affinity (:$LISTENER_AFFINITY_PORT)"     -A "$DESKTOP_UA" "http://$IP:$LISTENER_AFFINITY_PORT/app/home"
echo
echo "Note: the canary splits all of listener-canary (port $LISTENER_CANARY_PORT) into srv-web 90% / srv-canary 10%. Check the ratio with AGW_PUBLIC_IP=$IP ./canary-check.sh canary /app/home 100"
echo "      WAF block (UA) is the 403 from the User-Agent WAF rule (BlockDemoUA). Reproduce it with curl -A agw-block-demo"
echo "      The feature flag uses listener-flag, port $LISTENER_FLAG_PORT (flagMap): flag off is srv-flag-off, flag on is srv-flag-on (dedicated processes on port 8089)."
echo "      Listeners rr / rr-slow / lc (ports $LISTENER_RR_PORT / $LISTENER_RR_SLOW_PORT / $LISTENER_LC_PORT) show server selection; each shows the server that answered (srv-rr-a or srv-rr-b, srv-slow or srv-fast)."
echo "      srv-slow waits 3 s on purpose. Count servers and time with AGW_PUBLIC_IP=$IP ./lb-check.sh lc /app/home 100 6, one listener at a time (rr-slow and lc share the same servers)."
echo "      listener-affinity (port $LISTENER_AFFINITY_PORT) has cookie affinity: without a cookie it shows srv-aff-a or srv-aff-b; with one it stays on one server:"
echo "      curl -s -c jar -b jar -D - -o /dev/null http://$IP:$LISTENER_AFFINITY_PORT/app/home | grep -i x-backend-srv   (repeat; same server each time)"

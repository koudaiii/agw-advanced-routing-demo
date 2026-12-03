#!/usr/bin/env bash
# Sends the simulator's demo scenarios to the real gateway and prints which server answered.
set -uo pipefail
: "${AGW_PUBLIC_IP:?Set AGW_PUBLIC_IP to the Application Gateway public IP address, without a port (deploy.sh prints it at the end)}"
case "$AGW_PUBLIC_IP" in *:*)
  echo "AGW_PUBLIC_IP takes the IP address only ($AGW_PUBLIC_IP has a port); the scripts take the port from the listener (LISTENER_<NAME>_PORT in listeners.sh)" >&2
  exit 2 ;;
esac
B="http://$AGW_PUBLIC_IP"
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
run "Canary (:8080 90:10)" -A "$DESKTOP_UA" "http://$AGW_PUBLIC_IP:8080/app/home"
run "Campaign"         -A "$DESKTOP_UA" "$B/landing?campaign=summer&utm=mail"
run "Feature flag off" -A "$DESKTOP_UA" "http://$AGW_PUBLIC_IP:8100/"
run "Feature flag on"  -A "$DESKTOP_UA" -H "X-Feature: new" "http://$AGW_PUBLIC_IP:8100/"
run "Mobile"           -A "$IPHONE_UA" "$B/app/home"
run "WAF block (UA)" -A "agw-block-demo" "$B/app/home"
run "Round Robin (:8110)" -A "$DESKTOP_UA" "http://$AGW_PUBLIC_IP:8110/app/home"
run "RR slow (:8120)"      -A "$DESKTOP_UA" "http://$AGW_PUBLIC_IP:8120/app/home"
run "Least conn (:8130)"   -A "$DESKTOP_UA" "http://$AGW_PUBLIC_IP:8130/app/home"
run "Affinity (:8140)"     -A "$DESKTOP_UA" "http://$AGW_PUBLIC_IP:8140/app/home"
echo
echo "Note: the canary splits all of port 8080 into srv-web 90% / srv-canary 10%. Check the ratio with AGW_PUBLIC_IP=$AGW_PUBLIC_IP PORT=8080 ./canary-check.sh /app/home 100"
echo "      WAF block (UA) is the 403 from the User-Agent WAF rule (BlockDemoUA). Reproduce it with curl -A agw-block-demo"
echo "      The feature flag uses port 8100 (flagMap): flag off is srv-flag-off, flag on is srv-flag-on (dedicated processes on port 8089)."
echo "      Ports 8110 / 8120 / 8130 show server selection; each shows the server that answered (srv-rr-a or srv-rr-b, srv-slow or srv-fast)."
echo "      srv-slow waits 3 s on purpose. Count servers and time with AGW_PUBLIC_IP=$AGW_PUBLIC_IP PORT=8130 ./lb-check.sh /app/home 100 6, one port at a time (8120 and 8130 share the same servers)."
echo "      Port 8140 has cookie affinity: without a cookie it shows srv-aff-a or srv-aff-b; with one it stays on one server:"
echo "      curl -s -c jar -b jar -D - -o /dev/null http://$AGW_PUBLIC_IP:8140/app/home | grep -i x-backend-srv   (repeat; same server each time)"

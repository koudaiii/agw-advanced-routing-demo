#!/usr/bin/env bash
# Sends N consecutive requests to one URI and counts which server answered (x-backend-srv header).
# The first argument is the listener (its port comes from listeners.sh): http canary priority flag rr rr-slow lc affinity.
# The canary split is listener-wide on listener-canary (srv-web 90 : srv-canary 10).
# Usage:
#   AGW_PUBLIC_IP=<gateway public IP> ./canary-check.sh canary /app/home 100     # expect about 90 srv-web / 10 srv-canary
#   AGW_PUBLIC_IP=<gateway public IP> ./canary-check.sh priority /app/home 100   # all to srv-primary while it is healthy
#   AGW_PUBLIC_IP=<gateway public IP> ./canary-check.sh http /app/home 100       # advanced rules, no canary split
set -uo pipefail
: "${AGW_PUBLIC_IP:?Set AGW_PUBLIC_IP to the Application Gateway public IP address, without a port (deploy.sh prints it at the end)}"
case "$AGW_PUBLIC_IP" in *:*)
  echo "AGW_PUBLIC_IP takes the IP address only ($AGW_PUBLIC_IP has a port); the scripts take the port from the listener (LISTENER_<NAME>_PORT in listeners.sh)" >&2
  exit 2 ;;
esac
source "$(dirname "$0")/listeners.sh"
port="$(listener_port "${1:-}")" || exit 2
URI="${2:-/app/home}"
N="${3:-100}"
UA="Mozilla/5.0 (Windows NT 10.0; Win64; x64) Edge/131.0"
tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT

for _ in $(seq 1 "$N"); do
  srv="$(curl -s -o /dev/null -D - --max-time 10 -A "$UA" "http://$AGW_PUBLIC_IP:$port$URI" \
    | tr -d '\r' | awk -F': ' 'tolower($1)=="x-backend-srv"{print $2}')"
  echo "${srv:-(no srv header)}" >> "$tmp"
done

echo "listener: ${1} (port $port)  URI: $URI  requests: $N"
sort "$tmp" | uniq -c | sort -rn | awk -v n="$N" '{ printf "  %-24s %4d  (%5.1f%%)\n", $2, $1, $1 * 100 / n }'

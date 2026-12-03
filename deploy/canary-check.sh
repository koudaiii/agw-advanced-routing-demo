#!/usr/bin/env bash
# Sends N consecutive requests to one URI and counts which server answered (x-backend-srv header).
# The canary split is port-wide on port 8080 (srv-web 90 : srv-canary 10), so pass PORT=8080 (default 80).
# Usage:
#   AGW_PUBLIC_IP=<gateway public IP> PORT=8080 ./canary-check.sh /app/home 100   # expect about 90 srv-web / 10 srv-canary
#   AGW_PUBLIC_IP=<gateway public IP>           ./canary-check.sh /app/home 100   # port 80: advanced rules, no canary split
set -uo pipefail
: "${AGW_PUBLIC_IP:?Set AGW_PUBLIC_IP to the Application Gateway public IP address, without a port (deploy.sh prints it at the end)}"
case "$AGW_PUBLIC_IP" in *:*)
  echo "AGW_PUBLIC_IP takes the IP address only ($AGW_PUBLIC_IP has a port); the scripts add the port (canary-check.sh and lb-check.sh take it as PORT=)" >&2
  exit 2 ;;
esac
PORT="${PORT:-80}"
URI="${1:-/app/home}"
N="${2:-100}"
UA="Mozilla/5.0 (Windows NT 10.0; Win64; x64) Edge/131.0"
tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT

for _ in $(seq 1 "$N"); do
  srv="$(curl -s -o /dev/null -D - --max-time 10 -A "$UA" "http://$AGW_PUBLIC_IP:$PORT$URI" \
    | tr -d '\r' | awk -F': ' 'tolower($1)=="x-backend-srv"{print $2}')"
  echo "${srv:-(no srv header)}" >> "$tmp"
done

echo "URI: $URI  requests: $N"
sort "$tmp" | uniq -c | sort -rn | awk -v n="$N" '{ printf "  %-24s %4d  (%5.1f%%)\n", $2, $1, $1 * 100 / n }'

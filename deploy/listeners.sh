# The gateway listeners' ports, one variable per listener (sourced by e2e.sh, test.sh, canary-check.sh, lb-check.sh).
# The defaults are the frontend ports in main.bicep (tests/scripts.test.mjs checks that they match).
# Override one from the environment when a gateway uses other ports, e.g. LISTENER_CANARY_PORT=9080 ./e2e.sh.
LISTENER_NAMES="http canary priority flag rr rr-slow lc affinity"
LISTENER_HTTP_PORT="${LISTENER_HTTP_PORT:-80}"             # listener-http: advanced rules (advancedRoutingMap1)
LISTENER_CANARY_PORT="${LISTENER_CANARY_PORT:-8080}"       # listener-canary: canary split (canaryMap)
LISTENER_PRIORITY_PORT="${LISTENER_PRIORITY_PORT:-8090}"   # listener-priority: priority-based pools (priorityMap)
LISTENER_FLAG_PORT="${LISTENER_FLAG_PORT:-8100}"           # listener-flag: feature flag (flagMap)
LISTENER_RR_PORT="${LISTENER_RR_PORT:-8110}"               # listener-rr: Round Robin
LISTENER_RR_SLOW_PORT="${LISTENER_RR_SLOW_PORT:-8120}"     # listener-rr-slow: Round Robin with a slow server
LISTENER_LC_PORT="${LISTENER_LC_PORT:-8130}"               # listener-lc: Least Connections
LISTENER_AFFINITY_PORT="${LISTENER_AFFINITY_PORT:-8140}"   # listener-affinity: cookie affinity

for _name in $LISTENER_NAMES; do
  _var="LISTENER_$(printf '%s' "$_name" | tr 'a-z-' 'A-Z_')_PORT"
  case "${!_var}" in
    '' | *[!0-9]*) echo "$_var must be a port number (got \"${!_var}\")" >&2; exit 2 ;;
  esac
done
unset _name _var

# Prints the port of a listener given its name without "listener-" (e.g. canary, rr-slow).
listener_port() {
  local var=""
  case "$1" in *" "*) ;; *) case " $LISTENER_NAMES " in *" $1 "*) var=ok ;; esac ;; esac
  case "$var" in
    ok) ;;
    *) echo "Unknown listener \"$1\". Use one of: $LISTENER_NAMES" >&2; return 2 ;;
  esac
  var="LISTENER_$(printf '%s' "$1" | tr 'a-z-' 'A-Z_')_PORT"
  echo "${!var}"
}

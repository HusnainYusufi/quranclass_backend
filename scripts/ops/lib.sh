#!/usr/bin/env bash
# Shared helpers for scripts/ops/*.sh. Run the scripts from the repository
# checkout on a server (/opt/quranclass); they target Linux hosts.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT"

COMPOSE_ENV="${COMPOSE_ENV:-deploy/env/compose.env}"
if [[ ! -f "$COMPOSE_ENV" ]]; then
  echo "Missing $COMPOSE_ENV (copy deploy/env/compose.env.example)." >&2
  exit 1
fi
COMPOSE=(docker compose -f docker-compose.prod.yml --env-file "$COMPOSE_ENV")

log() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }

# Reads KEY from compose.env.
env_value() { grep -E "^$1=" "$COMPOSE_ENV" | tail -n1 | cut -d= -f2-; }

# Writes KEY=VALUE into compose.env (replacing an existing line).
set_env_value() {
  if grep -qE "^$1=" "$COMPOSE_ENV"; then
    sed -i "s|^$1=.*|$1=$2|" "$COMPOSE_ENV"
  else
    printf '%s=%s\n' "$1" "$2" >>"$COMPOSE_ENV"
  fi
}

# Waits until a service's container health check passes (or times out).
wait_healthy() {
  local service="$1" timeout="${2:-180}" waited=0 id status
  while ((waited < timeout)); do
    id="$("${COMPOSE[@]}" ps -q "$service" 2>/dev/null | head -n1)"
    if [[ -n "$id" ]]; then
      status="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$id")"
      case "$status" in
        healthy | running) return 0 ;;
        unhealthy | exited | dead) break ;;
      esac
    fi
    sleep 5
    waited=$((waited + 5))
  done
  log "Service $service is not healthy (status: ${status:-missing})."
  "${COMPOSE[@]}" logs --tail 50 "$service" || true
  return 1
}

confirm() {
  if [[ "${ASSUME_YES:-}" == "1" ]]; then return 0; fi
  read -r -p "$1 Type yes to continue: " answer
  [[ "$answer" == "yes" ]]
}

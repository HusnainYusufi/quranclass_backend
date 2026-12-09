#!/usr/bin/env bash
# Starts the previously deployed API/worker and portal images again
# (docs/ops/deployment.md, "Rollback"). Does not touch the database: the
# previous release must work with the current schema (expand/contract rule).
#
#   scripts/ops/rollback.sh
source "$(dirname "$0")/lib.sh"
export COMPOSE_PROFILES=app

STATE_DIR=deploy/env/.deploy
if [[ ! -f "$STATE_DIR/previous" ]]; then
  echo "No previous deploy recorded in $STATE_DIR/previous." >&2
  exit 1
fi
read -r API_TAG PORTAL_TAG COMMIT <"$STATE_DIR/previous"
if [[ -z "${API_TAG:-}" || -z "${PORTAL_TAG:-}" ]]; then
  echo "The previous deploy record is incomplete." >&2
  exit 1
fi

log "Rolling back to api=$API_TAG portal=$PORTAL_TAG"
BEFORE="$(git rev-parse HEAD)"
if [[ -n "${COMMIT:-}" ]]; then
  git checkout --quiet --detach "$COMMIT"
fi
set_env_value API_IMAGE_TAG "$API_TAG"
set_env_value PORTAL_IMAGE_TAG "$PORTAL_TAG"
"${COMPOSE[@]}" up -d --no-deps api worker portal
wait_healthy api 180
wait_healthy worker 120
wait_healthy portal 120
if ! git diff --quiet "$BEFORE" HEAD -- deploy/nginx; then
  log "Nginx configuration differs: recreating nginx"
  "${COMPOSE[@]}" up -d --no-deps --force-recreate nginx
fi
printf '%s\n' "$(git rev-parse HEAD)" >"$STATE_DIR/commit"
log "Rolled back. Investigate before deploying again; the failed tags are in $STATE_DIR/current."

#!/usr/bin/env bash
# Deploys new API/worker and portal images on the app VPS
# (docs/ops/deployment.md, "Routine deploy"). Called by the Deploy workflow
# over SSH after it checks out the matching backend commit, or by hand:
#
#   scripts/ops/deploy.sh <api-image-tag> <portal-image-tag>
#
# Steps: pull, migrate (forward only), restart api/worker/portal, wait for
# health. If the new version does not become healthy, the previous images are
# started again and the script fails. Migrations are never rolled back: every
# migration must keep the previous release working (expand, then contract).
source "$(dirname "$0")/lib.sh"
export COMPOSE_PROFILES=app

API_TAG="${1:?usage: deploy.sh <api-image-tag> <portal-image-tag>}"
PORTAL_TAG="${2:?usage: deploy.sh <api-image-tag> <portal-image-tag>}"
STATE_DIR=deploy/env/.deploy
mkdir -p "$STATE_DIR"

PREVIOUS_API="$(env_value API_IMAGE_TAG)"
PREVIOUS_PORTAL="$(env_value PORTAL_IMAGE_TAG)"
PREVIOUS_COMMIT="$(cat "$STATE_DIR/commit" 2>/dev/null || true)"
CURRENT_COMMIT="$(git rev-parse HEAD)"

log "Deploying api=$API_TAG portal=$PORTAL_TAG (was api=$PREVIOUS_API portal=$PREVIOUS_PORTAL)"
printf '%s %s %s\n' "$PREVIOUS_API" "$PREVIOUS_PORTAL" "$PREVIOUS_COMMIT" >"$STATE_DIR/previous"

set_env_value API_IMAGE_TAG "$API_TAG"
set_env_value PORTAL_IMAGE_TAG "$PORTAL_TAG"

rollback() {
  log "Deploy failed: starting the previous images again."
  set_env_value API_IMAGE_TAG "$PREVIOUS_API"
  set_env_value PORTAL_IMAGE_TAG "$PREVIOUS_PORTAL"
  "${COMPOSE[@]}" up -d --no-deps api worker portal || true
  exit 1
}

"${COMPOSE[@]}" --profile app --profile migrate pull api worker portal migrate || rollback

log "Running migrations"
"${COMPOSE[@]}" --profile migrate run --rm migrate || rollback

log "Starting the new version"
"${COMPOSE[@]}" up -d --no-deps api || rollback
wait_healthy api 180 || rollback
"${COMPOSE[@]}" up -d --no-deps worker portal || rollback
wait_healthy worker 120 || rollback
wait_healthy portal 120 || rollback

# Edge and identity configuration lives in this checkout: apply changes to it.
if [[ -n "$PREVIOUS_COMMIT" ]] && ! git diff --quiet "$PREVIOUS_COMMIT" "$CURRENT_COMMIT" -- deploy/nginx; then
  log "Nginx configuration changed: recreating nginx"
  "${COMPOSE[@]}" up -d --no-deps --force-recreate nginx
fi
"${COMPOSE[@]}" up -d --no-deps nginx keycloak clamav

printf '%s\n' "$CURRENT_COMMIT" >"$STATE_DIR/commit"
printf '%s %s %s\n' "$API_TAG" "$PORTAL_TAG" "$CURRENT_COMMIT" >"$STATE_DIR/current"
docker image prune -f --filter "until=168h" >/dev/null || true
log "Deployed api=$API_TAG portal=$PORTAL_TAG"

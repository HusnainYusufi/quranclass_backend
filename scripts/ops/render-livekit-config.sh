#!/usr/bin/env bash
# Renders the media VPS configs from builder templates (docs/MEDIA.md) into
# deploy/livekit/rendered/, which docker-compose.prod.yml mounts:
#   docker/livekit/livekit.production.yaml -> livekit.yaml
#   docker/livekit/caddy.production.yaml   -> caddy.yaml
# Fills <DOMAIN> from compose.env and <API_KEY> from deploy/env/livekit.env (the
# key part of LIVEKIT_KEYS), and adds the Prometheus endpoint that
# deploy/monitoring scrapes if the LiveKit template has none.
#
#   scripts/ops/render-livekit-config.sh
source "$(dirname "$0")/lib.sh"

TEMPLATE=docker/livekit/livekit.production.yaml
OUT=deploy/livekit/rendered/livekit.yaml
CADDY_TEMPLATE=docker/livekit/caddy.production.yaml
CADDY_OUT=deploy/livekit/rendered/caddy.yaml
DOMAIN="$(env_value DOMAIN)"
KEYS_LINE="$(grep -E '^LIVEKIT_KEYS=' deploy/env/livekit.env | tail -n1 | cut -d= -f2-)"
API_KEY="${KEYS_LINE%%:*}"
API_KEY="${API_KEY// /}"

if [[ -z "$DOMAIN" || -z "$API_KEY" || "$API_KEY" == CHANGE_ME* ]]; then
  echo "Set DOMAIN in $COMPOSE_ENV and LIVEKIT_KEYS in deploy/env/livekit.env first." >&2
  exit 1
fi

mkdir -p "$(dirname "$OUT")"
sed -e "s|<DOMAIN>|$DOMAIN|g" -e "s|<API_KEY>|$API_KEY|g" "$TEMPLATE" >"$OUT"
sed -e "s|<DOMAIN>|$DOMAIN|g" "$CADDY_TEMPLATE" >"$CADDY_OUT"
if ! grep -qE '^prometheus_port:' "$OUT"; then
  # Scraped over the private network; the firewall keeps 6789 closed to the internet.
  printf '\n# Added by render-livekit-config.sh (deploy/monitoring).\nprometheus_port: 6789\n' >>"$OUT"
fi
# Commented-out lines (the optional redis block) may keep their placeholders.
if grep -vE '^\s*#' "$OUT" "$CADDY_OUT" | grep -qE '<[A-Z_]+>'; then
  echo "Unfilled placeholders remain:" >&2
  grep -nE '<[A-Z_]+>' "$OUT" "$CADDY_OUT" | grep -vE ':\s*#' >&2
  exit 1
fi
log "Wrote $OUT and $CADDY_OUT. Apply with: docker compose ... --profile media up -d livekit caddy"

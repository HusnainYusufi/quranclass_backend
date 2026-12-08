#!/usr/bin/env bash
# Restores the production database from pgBackRest on the db VPS
# (docs/ops/backup-and-restore.md, "Restore"). This replaces the live data
# directory: stop the app first (scripts/ops/deploy.sh is not involved).
#
#   scripts/ops/restore-postgres.sh latest
#   scripts/ops/restore-postgres.sh time "2026-12-07 09:30:00+00"
#   scripts/ops/restore-postgres.sh backup 20261206-211502F
#
# "latest" replays all archived WAL (use after losing the server or disk).
# "time" stops just before the given moment (use after a bad migration or a
# mistaken delete; pick a time shortly before it, in UTC).
source "$(dirname "$0")/lib.sh"
export COMPOSE_PROFILES=db

MODE="${1:?usage: restore-postgres.sh latest | time <timestamp> | backup <label>}"
ARGS=(--stanza=quranclass --delta --log-level-console=info)
case "$MODE" in
  latest) ARGS+=(--type=default) ;;
  time) ARGS+=(--type=time "--target=${2:?timestamp required, e.g. \"2026-12-07 09:30:00+00\"}" --target-action=promote) ;;
  backup) ARGS+=("--set=${2:?backup label required (see backup-postgres.sh info)}" --type=immediate --target-action=promote) ;;
  *)
    echo "Unknown mode: $MODE" >&2
    exit 1
    ;;
esac

echo "This stops PostgreSQL and overwrites its data directory with the restored copy."
echo "Stop the API and worker on the app VPS first (docker compose ... stop api worker)."
confirm "Restore the production database ($MODE ${2:-})?" || exit 1

START=$(date +%s)
log "Stopping postgres"
"${COMPOSE[@]}" stop postgres postgres-exporter
log "Restoring ($MODE ${2:-})"
"${COMPOSE[@]}" run --rm --no-deps --user postgres --entrypoint pgbackrest postgres "${ARGS[@]}" restore
log "Starting postgres (WAL replay can take a while; follow with: docker compose ... logs -f postgres)"
"${COMPOSE[@]}" up -d postgres postgres-exporter
wait_healthy postgres 3600
log "PostgreSQL is accepting connections after $(($(date +%s) - START)) s."
cat <<'NEXT'
Next steps (docs/ops/backup-and-restore.md, "After a restore"):
  1. Check the data: scripts/ops/restore-drill.sh has the sanity queries.
  2. After a point-in-time restore the cluster is on a new timeline: take a full
     backup now (scripts/ops/backup-postgres.sh full).
  3. Start the API and worker on the app VPS again.
NEXT

#!/usr/bin/env bash
# Monthly restore drill (docs/ops/backup-and-restore.md, "Restore drill").
# Restores the latest backup plus archived WAL into a throwaway container and
# volume, runs sanity queries, prints how long it took (RTO evidence) and how
# old the newest row is (RPO evidence), then deletes the copy. Production is
# not touched: the copy has no published ports and archiving is switched off
# so it never writes to the backup repository.
#
#   scripts/ops/restore-drill.sh                    on the db VPS (or any host with the env files)
#   KEEP=1 scripts/ops/restore-drill.sh             keep the copy for inspection
source "$(dirname "$0")/lib.sh"

STAMP="$(date -u +%Y%m%d%H%M%S)"
VOLUME="quranclass_restore_drill_$STAMP"
NAME="quranclass-restore-drill-$STAMP"
REGISTRY="$(env_value REGISTRY)"
IMAGE="$REGISTRY/quranclass-postgres:$(env_value POSTGRES_IMAGE_TAG || echo 18)"
COMMON=(-v "$VOLUME:/var/lib/postgresql"
  -v "$REPO_ROOT/deploy/postgres/pgbackrest.conf:/etc/pgbackrest/pgbackrest.conf:ro"
  --env-file deploy/env/pgbackrest.env)

cleanup() {
  if [[ "${KEEP:-}" == "1" ]]; then
    log "KEEP=1: container $NAME and volume $VOLUME left in place. Remove with:"
    log "  docker rm -f $NAME && docker volume rm $VOLUME"
    return
  fi
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  docker volume rm "$VOLUME" >/dev/null 2>&1 || true
}
trap cleanup EXIT

START=$(date +%s)
log "Drill $STAMP: restoring the latest backup into volume $VOLUME"
docker volume create "$VOLUME" >/dev/null
docker run --rm --user postgres "${COMMON[@]}" --entrypoint pgbackrest "$IMAGE" \
  --stanza=quranclass --type=default --archive-mode=off --log-level-console=warn restore

log "Starting the restored copy (WAL replay)"
# Small memory settings: the drill shares the host with production.
docker run -d --name "$NAME" --user postgres "${COMMON[@]}" "$IMAGE" \
  postgres -c shared_buffers=256MB -c max_connections=20 -c archive_mode=off >/dev/null
for _ in $(seq 1 720); do
  if docker exec "$NAME" pg_isready -q -U postgres 2>/dev/null \
    && [[ "$(docker exec "$NAME" psql -U postgres -tAc 'select pg_is_in_recovery()' 2>/dev/null)" == "f" ]]; then
    break
  fi
  sleep 5
done
READY=$(date +%s)

sql() { docker exec "$NAME" psql -U postgres -d "$1" -v ON_ERROR_STOP=1 -tAc "$2"; }
log "Restore and replay took $((READY - START)) s (target RTO: 4 h = 14400 s)."
log "Databases: $(sql postgres "select string_agg(datname, ', ' order by datname) from pg_database where not datistemplate")"
log "quranclass tables: $(sql quranclass "select count(*) from information_schema.tables where table_schema = 'public'")"
log "Last migration: $(sql quranclass "select migration_name || ' at ' || finished_at from _prisma_migrations where finished_at is not null order by finished_at desc limit 1")"
# RPO evidence: the newest transaction recovered, compared with now. With
# archive_timeout 60 s this should be a minute or two (target: 15 min).
log "Newest recovered transaction: $(sql postgres "select coalesce(pg_last_xact_replay_timestamp()::text, 'n/a')") (now: $(date -u '+%F %T+00'))"
log "Newest outbox event: $(sql quranclass "select coalesce(max(created_at)::text, 'none') from outbox_events" 2>/dev/null || echo 'n/a')"
log "Keycloak realms: $(sql keycloak "select string_agg(name, ', ') from realm" 2>/dev/null || echo 'keycloak database not found')"
log "Drill $STAMP passed. Record the timings in docs/ops/backup-and-restore.md (Drill log)."

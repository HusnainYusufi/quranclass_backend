#!/usr/bin/env bash
# pgBackRest backup on the db VPS (docs/ops/backup-and-restore.md).
#
#   scripts/ops/backup-postgres.sh full|diff|incr   one backup (cron: deploy/postgres/backup.cron)
#   scripts/ops/backup-postgres.sh init             first time: create the stanza and check archiving
#   scripts/ops/backup-postgres.sh info             list backups and the WAL archive range
source "$(dirname "$0")/lib.sh"
export COMPOSE_PROFILES=db

TYPE="${1:?usage: backup-postgres.sh full|diff|incr|init|info}"
PGBR=("${COMPOSE[@]}" exec -T --user postgres postgres pgbackrest --stanza=quranclass)

case "$TYPE" in
  init)
    "${PGBR[@]}" stanza-create
    "${PGBR[@]}" check
    "${PGBR[@]}" --type=full backup
    ;;
  info)
    "${PGBR[@]}" info
    ;;
  full | diff | incr)
    log "Starting $TYPE backup"
    "${PGBR[@]}" --type="$TYPE" backup
    "${PGBR[@]}" expire
    log "Finished $TYPE backup"
    ;;
  *)
    echo "Unknown backup type: $TYPE" >&2
    exit 1
    ;;
esac

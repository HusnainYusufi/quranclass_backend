#!/usr/bin/env bash
# Copies the uploads bucket to a replica bucket at a second provider or region
# (docs/ops/backup-and-restore.md, "Object storage"). Run hourly from cron on
# the app VPS. Files deleted or overwritten in the primary are moved to
# deleted/<date>/ in the replica instead of being lost; a lifecycle rule on the
# replica expires deleted/ after 30 days, so erasure requests still complete.
#
#   scripts/ops/storage-replicate.sh            copy changes
#   scripts/ops/storage-replicate.sh --dry-run  show what would change
#
# Settings: deploy/env/storage-replica.env (see the .example).
source "$(dirname "$0")/lib.sh"

ENV_FILE=deploy/env/storage-replica.env
[[ -f "$ENV_FILE" ]] || {
  echo "Missing $ENV_FILE (copy $ENV_FILE.example)." >&2
  exit 1
}
set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a

log "Replicating $SOURCE_BUCKET to $REPLICA_BUCKET"
docker run --rm --env-file "$ENV_FILE" "rclone/rclone:${RCLONE_VERSION:-latest}" \
  sync "source:$SOURCE_BUCKET" "replica:$REPLICA_BUCKET/current" \
  --backup-dir "replica:$REPLICA_BUCKET/deleted/$(date -u +%Y-%m-%d)" \
  --checksum --fast-list --transfers 8 --s3-no-check-bucket --stats-one-line --stats 0 \
  "$@"
log "Replication finished"

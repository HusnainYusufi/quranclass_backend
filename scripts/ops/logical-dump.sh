#!/usr/bin/env bash
# Nightly logical dumps of the quranclass and keycloak databases on the db VPS
# (docs/ops/backup-and-restore.md, "Logical dumps"). They complement pgBackRest:
# a dump restores one table or one realm without a full point-in-time restore.
# Each dump is encrypted on this host (AES-256, key LOGICAL_DUMP_PASSPHRASE)
# and streamed to the backup bucket under logical/; nothing is written to disk.
# Expire old dumps with a bucket lifecycle rule on logical/ (30 days).
#
#   scripts/ops/logical-dump.sh
#
# Decrypt a dump:
#   openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass env:LOGICAL_DUMP_PASSPHRASE \
#     -in quranclass.dump.enc -out quranclass.dump
source "$(dirname "$0")/lib.sh"
export COMPOSE_PROFILES=db

set -a
# shellcheck disable=SC1091
source deploy/env/pgbackrest.env
# shellcheck disable=SC1091
source deploy/env/logical-dump.env
set +a
: "${LOGICAL_DUMP_PASSPHRASE:?set LOGICAL_DUMP_PASSPHRASE in deploy/env/logical-dump.env}"

PREFIX="logical/$(date -u +%Y/%m/%d)"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
AWS=(docker run --rm -i
  -e AWS_ACCESS_KEY_ID="$PGBACKREST_REPO1_S3_KEY"
  -e AWS_SECRET_ACCESS_KEY="$PGBACKREST_REPO1_S3_KEY_SECRET"
  -e AWS_DEFAULT_REGION="$PGBACKREST_REPO1_S3_REGION"
  # Many S3-compatible stores reject the newer default checksums.
  -e AWS_REQUEST_CHECKSUM_CALCULATION=when_required
  -e AWS_RESPONSE_CHECKSUM_VALIDATION=when_required
  "amazon/aws-cli:${AWS_CLI_VERSION:-latest}" --endpoint-url "https://$PGBACKREST_REPO1_S3_ENDPOINT")

for db in quranclass keycloak; do
  key="s3://$PGBACKREST_REPO1_S3_BUCKET/$PREFIX/$db-$STAMP.dump.enc"
  log "Dumping $db to $key"
  "${COMPOSE[@]}" exec -T postgres pg_dump -U postgres --format=custom --compress=zstd:3 "$db" \
    | openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -pass env:LOGICAL_DUMP_PASSPHRASE \
    | "${AWS[@]}" s3 cp --only-show-errors - "$key"
done
log "Logical dumps finished"

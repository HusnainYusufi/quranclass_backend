# Backup, restore and disaster recovery

Targets (PRD §29, AC-36): **RPO 15 minutes** (at most 15 minutes of data lost) and **RTO 4 hours** (service back within 4 hours). A restore is tested every month.

## 1. What is backed up

| Data | How | Where | Kept |
|---|---|---|---|
| PostgreSQL: `quranclass` and `keycloak` databases | pgBackRest: continuous WAL archiving plus full, differential and incremental backups, encrypted (AES-256) before upload | backup bucket, `pgbackrest/quranclass/` | 4 weekly fulls, so point-in-time recovery reaches back about 28 days |
| The same databases, as SQL | `pg_dump` nightly, encrypted on the host | backup bucket, `logical/YYYY/MM/DD/` | 30 days (bucket lifecycle rule) |
| Uploads: documents, payment proofs, CMS media, certificates | provider versioning where available, plus an hourly copy to a second provider or region | replica bucket, `current/` and `deleted/<date>/` | deleted or overwritten files 30 days |
| Keycloak realm | inside the `keycloak` database (above). The realm template is in git | | |
| Configuration | git (compose, nginx, monitoring, realm overlay) | GitHub | history |
| Secrets and keys | password manager, plus an offline escrow copy (section 7) | | |

Nothing else holds state:

- LiveKit, the API and the worker are stateless.
- Redis is not used yet.
- ClamAV downloads its signatures again.
- Prometheus data is disposable.

### How the targets are met

- **RPO:** PostgreSQL archives each WAL segment within `archive_timeout = 60s` (`deploy/postgres/postgresql.conf`), asynchronously, through a local spool. Under normal conditions about a minute of data is at risk. The `BackupTooOld` and `BackupStanzaError` alerts (observability.md) catch archiving that stopped.
- **RTO:** a restore needs the latest full backup, plus the differential and incremental backups since it, plus at most 6 hours of WAL to replay (incrementals run every 6 hours). For a database of tens of GB that is well under an hour on the db VPS. The monthly drill measures the real number.

## 2. Setup

Done once, during the first deploy (deployment.md §7.1):

1. Create a backup bucket separate from uploads, with an access key limited to it. If the provider supports object lock or versioning on it, turn it on, so a stolen key cannot delete backups.
2. Fill in the env files:
   - `deploy/env/pgbackrest.env`: endpoint, bucket, region, keys and `PGBACKREST_REPO1_CIPHER_PASS`;
   - `deploy/env/logical-dump.env`: `LOGICAL_DUMP_PASSPHRASE`, a different value. Generate each with `openssl rand -base64 48`.
   - Put both passphrases in the password manager **before** the first backup.
3. Start the db profile, then run `scripts/ops/backup-postgres.sh init`. It runs `stanza-create`, `check` (which proves WAL reaches the bucket) and a first full backup.
4. Install the schedule: `sudo cp deploy/postgres/backup.cron /etc/cron.d/quranclass-backup`.
5. Add a lifecycle rule to the backup bucket: expire `logical/` after 30 days. Never expire `pgbackrest/`: pgBackRest manages its own retention.
6. Confirm the pgBackRest exporter target is up in Prometheus. `scripts/ops/backup-postgres.sh info` lists backups and the WAL range.

### Schedule (`deploy/postgres/backup.cron`, UTC)

| When | What |
|---|---|
| Continuous | WAL archiving |
| Sunday 21:15 (02:15 PKT) | full backup |
| Monday to Saturday 21:15 | differential backup |
| 03:45, 09:45, 15:45 daily | incremental backup |
| 22:30 daily | encrypted logical dumps of both databases |
| First Sunday of the month, 04:00 | restore drill |

Logs go to `/var/log/quranclass-backup.log` and `/var/log/quranclass-restore-drill.log`. Add both to logrotate.

## 3. Object storage

Uploads are written once and rarely changed. They are protected in three ways:

- **Versioning:** turn on bucket versioning on the uploads bucket if the provider supports it (`aws s3api put-bucket-versioning --bucket <bucket> --versioning-configuration Status=Enabled --endpoint-url <endpoint>`). Add a lifecycle rule that expires noncurrent versions after 30 days. Some S3-compatible providers have no versioning: there, the replica is the only protection.
- **Replica:** run `scripts/ops/storage-replicate.sh` hourly from the app VPS. The cron line is `5 * * * * root /opt/quranclass/scripts/ops/storage-replicate.sh >>/var/log/quranclass-storage.log 2>&1`. It syncs to `current/` in a bucket at another provider or region. Files deleted or replaced in the primary move to `deleted/<date>/`. A lifecycle rule on the replica expires `deleted/` after 30 days, so erasure requests (PRD §28) still complete within 30 days. Settings: `deploy/env/storage-replica.env`.
- **Least privilege:** the API key can read and write its bucket but not change bucket settings. The replica's write key belongs to the replica only.

To recover a deleted upload:

1. Copy it back from `deleted/<date>/<key>`, or from `current/<key>` in the replica, to the same key in the primary bucket.
2. The database row still references it by key, so nothing else changes.

## 4. Restore procedures

All commands run on the db VPS from `/opt/quranclass`. Stop the API and worker first, so nothing writes during the restore: on the app VPS, run `docker compose -f docker-compose.prod.yml --env-file deploy/env/compose.env stop api worker`. Then the portal shows its error state instead of failing half-way.

### 4.1 Lost server or disk (restore everything)

1. Provision a new db VPS (deployment.md §2), with the same private IP if possible. Otherwise update `DB_PRIVATE_IP` and the `DATABASE_URL`s.
2. Restore `deploy/env/postgres.env` and `pgbackrest.env` from the password manager. The cipher pass must be the original one.
3. Start PostgreSQL once so the volume exists, then stop it: `docker compose ... --profile db up -d postgres && docker compose ... stop postgres`.
4. `scripts/ops/restore-postgres.sh latest`. This replays all archived WAL.
5. Take a full backup: `scripts/ops/backup-postgres.sh full`.
6. Start the API and worker. Check the readiness endpoint and sign in.

### 4.2 Point-in-time restore (bad migration, mistaken delete)

1. Find the moment just before the damage, in UTC. Sources: the audit log, the API logs, or the migration time in `_prisma_migrations`.
2. `scripts/ops/restore-postgres.sh time "2026-12-07 09:30:00+00"`.
3. The cluster is now on a new timeline. Take a full backup at once: `scripts/ops/backup-postgres.sh full`.
4. If a migration caused it, deploy the previous application release before starting the API (deployment.md §10).
5. Writes made after the restore point are lost. For payments, compare the restored ledger with bank statements and the uploaded proofs, and re-enter what is missing.

This restores both databases to the same moment, Keycloak included. Users who registered after that moment must register again.

### 4.3 One table or a few rows (logical dump)

Use this when only some data is wrong and everything else must stay current.

```sh
# aws CLI on any machine, or the amazon/aws-cli container as in scripts/ops/logical-dump.sh
aws s3 cp s3://<backup-bucket>/logical/2026/12/07/quranclass-20261207T223000Z.dump.enc . --endpoint-url https://<endpoint>
openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass env:LOGICAL_DUMP_PASSPHRASE \
  -in quranclass-20261207T223000Z.dump.enc -out quranclass.dump
# Restore into a scratch database, then copy the rows you need with SQL:
docker compose ... exec -T postgres createdb -U postgres scratch
docker compose ... exec -T postgres pg_restore -U postgres -d scratch --no-owner < quranclass.dump
```

Copy rows back inside a transaction as `quranclass_owner`, then drop `scratch`. Delete the decrypted dump afterwards.

### 4.4 Keycloak only

Keycloak's data is in the `keycloak` database. Restore it from the logical dump as in 4.3, into a database named `keycloak`, with Keycloak stopped. A point-in-time restore (4.2) also restores Keycloak, but it rewinds application data too.

### After any restore

1. Run the sanity queries from `scripts/ops/restore-drill.sh` against the restored database.
2. Take a full backup.
3. Start the API and worker. Watch Sentry and the `JobFailing` and `OutboxBacklog` alerts for an hour: events from the gap are delivered again, and handlers are idempotent.
4. Write an incident note: what was lost, between which times, and who was told.

## 5. Restore drill (AC-36)

`scripts/ops/restore-drill.sh` runs on the first Sunday of every month from cron. It:

1. restores the latest backup plus all archived WAL into a new Docker volume, from the same image;
2. starts a throwaway PostgreSQL on it, with no published ports and archiving off, so it cannot write to the backup repo;
3. prints:
   - the restore time, to compare with RTO;
   - the newest recovered transaction compared with now, for RPO;
   - the databases;
   - the table count;
   - the last migration;
   - the newest outbox event;
   - the Keycloak realms;
4. deletes the container and volume. Set `KEEP=1` to keep them for inspection.

It can also run on staging or on a spare VPS that has `deploy/env/pgbackrest.env` and the compose env. A drill on separate hardware is the better test once a quarter.

After each drill, add a row below. A drill passes when:

- the restore completes;
- the newest transaction is within 15 minutes of the drill start;
- the total time is under 4 hours.

### Drill log

| Date | Where | Backup used | Restore time | Newest transaction lag | Result | By |
|---|---|---|---|---|---|---|
| | | | | | | |

## 6. Failure scenarios

| Scenario | Effect | Response |
|---|---|---|
| db VPS down | API not ready; portal shows errors | Provider console. If it is not back within 1 hour, use §4.1 |
| app VPS down | Site down | Provision a new app VPS (deployment.md §7.4). No data lives there |
| media VPS down | Classes cannot connect; the rest works | Provision a new media VPS (deployment.md §7.2) and move the `rtc.` and `turn.` DNS records |
| Object storage outage | Uploads and downloads fail | Wait, or point `S3_*` at the replica (read-only use) |
| Backup bucket unreachable | WAL piles up in the spool, up to 8 GiB (`archive-push-queue-max`) | `BackupStanzaError` alerts; fix credentials or the endpoint. Beyond the limit, pgBackRest discards queued WAL so the disk does not fill. Point-in-time recovery then has a gap: take a full backup once archiving works again |
| Ransomware or a stolen admin key | | Restore from the backup bucket, whose key is held only by the db VPS, into new machines with rotated secrets |

## 7. Key escrow

Backups are useless without these values. Keep each in the team password manager **and** in an offline copy: a sealed printout or an encrypted USB key in a safe, held by two named people.

- `PGBACKREST_REPO1_CIPHER_PASS`: decrypts every pgBackRest backup.
- `LOGICAL_DUMP_PASSPHRASE`: decrypts the logical dumps.
- `FIELD_ENCRYPTION_KEYS` (every key ever used) and `FIELD_INDEX_KEY`: decrypt CNIC numbers, phone numbers and other encrypted fields inside the database.
- The backup bucket's access key.
- PostgreSQL superuser password.

Review the escrow when someone with access leaves, and after every key rotation.

# PostgreSQL 18 with pgBackRest for continuous WAL archiving and point-in-time
# recovery (docs/ops/backup-and-restore.md). Built by CI as
# ghcr.io/<owner>/quranclass-postgres:18.
FROM postgres:18

# The image already trusts the PostgreSQL apt repository (PGDG), which ships pgBackRest.
RUN apt-get update \
 && apt-get install -y --no-install-recommends pgbackrest ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && mkdir -p /var/spool/pgbackrest /var/log/pgbackrest /var/lib/pgbackrest /etc/pgbackrest \
 && chown -R postgres:postgres /var/spool/pgbackrest /var/log/pgbackrest /var/lib/pgbackrest

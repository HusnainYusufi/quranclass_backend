# Environment files

Each `*.example` here is a template. On a server, copy it without the `.example` suffix, fill every `CHANGE_ME`, and restrict it (`chown root:root`, `chmod 600`). Filled files are ignored by git and never leave the machine they belong to.

| File | Used by | Machine |
|---|---|---|
| `compose.env` | `docker compose --env-file` (interpolation) | all |
| `api.env` (from `.env.production.example` or `.env.staging.example` at the repository root) | api, worker | app |
| `migrate.env` | migrate (schema owner) | app |
| `portal.env` | portal | app |
| `keycloak.env` | keycloak | app |
| `keycloak-realm.env` | `scripts/ops/render-keycloak-realm.mjs` | your machine or app |
| `postgres.env`, `pgbackrest.env` | postgres, pgbackrest-exporter, `scripts/ops/logical-dump.sh` | db |
| `logical-dump.env` | `scripts/ops/logical-dump.sh` | db |
| `postgres-exporter.env` | postgres-exporter | db |
| `livekit.env` | livekit, `scripts/ops/render-livekit-config.sh` | media |
| `storage-replica.env` | `scripts/ops/storage-replicate.sh` | app |
| `grafana.env`, `metrics_token`, `alertmanager/*` | docker-compose.ops.yml | app |

`metrics_token` holds the API's `METRICS_TOKEN` alone, without a trailing newline (mode 0400), for Prometheus.

`deploy/env/.deploy/` is written by `scripts/ops/deploy.sh`: the current and previous image tags, used by `rollback.sh`.

Secrets are listed, with their owners and rotation steps, in docs/ops/deployment.md ("Secrets").

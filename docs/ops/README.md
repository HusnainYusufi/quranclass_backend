# Operations handbook

How Quran Class is deployed, backed up, monitored and connected to outside services. Written for the engineers who run production. User-facing guides are in [../guides](../guides/README.md).

| Document | Covers |
|---|---|
| [deployment.md](deployment.md) | Topology, provisioning, firewall, Cloudflare, secrets, first deploy, CI/CD, routine deploys, rollback, staging |
| [backup-and-restore.md](backup-and-restore.md) | RPO/RTO, pgBackRest, logical dumps, object storage, restore procedures, the monthly restore drill, key escrow |
| [observability.md](observability.md) | Sentry, metrics, health checks, Prometheus alerts, Grafana, uptime checks, logs |
| [integrations.md](integrations.md) | SMS (Twilio), email (SMTP), ClamAV, LiveKit and TURN, Keycloak, Sentry, object storage, Redis |
| [security-headers.md](security-headers.md) | Portal Content-Security-Policy and other response headers |
| [../MEDIA.md](../MEDIA.md) | LiveKit and TURN design, ports, capacity |
| [../ERD.md](../ERD.md) | Database diagram, generated from `prisma/schema` (`pnpm docs:erd`) |

## Files in the repository

| Path | Purpose |
|---|---|
| `Dockerfile` | API image (`runtime` target; the worker runs the same image) and migration image (`migrate` target) |
| `docker-compose.prod.yml` | Production and staging stack, one file with profiles `app`, `db`, `media`, `migrate` |
| `docker-compose.ops.yml` | Prometheus, Alertmanager, Grafana, Blackbox exporter |
| `deploy/env/*.example` | Environment file templates for each service, without secrets |
| `deploy/nginx/` | Edge Nginx on the app VPS: TLS, host routing, headers, rate limits |
| `deploy/postgres/` | PostgreSQL image with pgBackRest, server config, roles, backup cron |
| `deploy/keycloak/realm.production.json` | Production overlay for the realm import |
| `deploy/monitoring/` | Prometheus config and alert rules, Alertmanager, Grafana dashboards |
| `docker/livekit/*.production.yaml` | LiveKit and Caddy templates for the media VPS (owned by the media docs) |
| `scripts/ops/` | Deploy, rollback, backup, restore, drill, firewall and render scripts |
| `.github/workflows/` | CI (`ci.yml`) and manual deploy (`deploy.yml`) |

The portal repository has its own `Dockerfile` and `.github/workflows/ci.yml`.

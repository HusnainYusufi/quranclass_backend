# Observability

Errors go to Sentry, metrics to Prometheus with alerts through Alertmanager, dashboards to Grafana, and logs to Docker's JSON logs. An external uptime monitor watches the public endpoints (PRD §29, ARCHITECTURE §11).

## 1. Errors: Sentry

Sentry is off unless a DSN is set. Use one Sentry project for the API and worker and one for the portal.

| Setting | Where | Notes |
|---|---|---|
| `SENTRY_DSN` | `api.env` (api and worker) | Loaded before the app by `node --import ./dist/instrument.js` (`src/instrument.ts`) |
| `SENTRY_ENVIRONMENT` | `api.env`, `portal.env` | `production`, `staging` |
| `SENTRY_TRACES_SAMPLE_RATE` | `api.env`, `portal.env` | 0 to 1. Start at `0.05` in production |
| `APP_VERSION` | set by the image build to the commit SHA | Becomes the Sentry release |
| `SENTRY_DSN` | `portal.env` | Server-side portal errors (`src/instrumentation.ts`) |
| `NEXT_PUBLIC_SENTRY_DSN` | portal repository variable, used at image build | Browser errors (`src/instrumentation-client.ts`). Also allowed by the CSP |

What is reported:

- API responses with status 500 and above, tagged with the problem code.
- Jobs that throw (`JobRunner`).
- Outbox events that have failed their final attempt.
- Unhandled portal errors.

Personal data is kept out:

- No request bodies, cookies or user details are sent.
- The `authorization`, `cookie` and `x-qc-proxy-secret` headers are removed.
- `beforeSend` removes them again as a second guard.

Do not add `Sentry.setUser` with names or phone numbers.

## 2. Health checks

| Endpoint | Meaning | Used by |
|---|---|---|
| `GET /health/live` (api, port 4000) | The process is running. No dependency checks | Docker health check, restart decisions |
| `GET /health/ready` (api) | The database answers within 2 s | `deploy.sh`, the uptime monitor (`https://api.DOMAIN/health/ready`) |
| `GET /health/live` (worker, `METRICS_PORT` 9464) | The worker process is running | Docker health check |
| `GET /en` (portal, port 3300) | The portal renders | Docker health check |
| Keycloak `:9000/health/ready` | Keycloak is ready | Docker health check, Prometheus |

## 3. Metrics

The API serves Prometheus metrics at `/metrics` on port 4000, outside `/api/v1`. The worker serves them on `METRICS_PORT` (9464).

- **With `METRICS_TOKEN` set:** requests need `Authorization: Bearer <token>`.
- **Without the token:** `/metrics` is open in development and returns 404 in production.
- **At the edge:** nginx returns 404 for `/metrics` on `api.DOMAIN`, so only Prometheus on the private Docker network can read it.

| Metric | Labels | Meaning |
|---|---|---|
| `http_requests_total` | `method`, `route`, `status` | Requests by route pattern (for example `/api/v1/bookings/:id`), not by raw URL |
| `http_request_duration_seconds` | `method`, `route`, `status` | Latency histogram |
| `quranclass_job_runs_total` | `job`, `outcome` | Job runs, `success` or `failure` |
| `quranclass_job_duration_seconds` | `job` | Job run time |
| `quranclass_job_last_success_timestamp_seconds` | `job` | When each job last succeeded |
| `quranclass_job_interval_seconds` | `job` | Each job's configured interval (for the stall alert) |
| `quranclass_outbox_events` | `state` (`pending`, `failed`) | Outbox rows waiting, or out of attempts |
| `quranclass_outbox_oldest_pending_age_seconds` | | Age of the oldest pending event |
| `quranclass_outbox_handler_failures_total` | `type` | Handler failures by event type |
| Node.js defaults (`process_*`, `nodejs_*`) | | Memory, event loop lag, GC |

LiveKit webhook health comes from `http_requests_total{route="/api/v1/webhooks/livekit"}`. LiveKit's own metrics (rooms, participants, packet loss) come from its Prometheus port 6789, which `render-livekit-config.sh` turns on. PostgreSQL, pgBackRest, Keycloak and each host have their own exporters (`deploy/monitoring/prometheus/prometheus.yml`).

## 4. Prometheus, Alertmanager and Grafana

`docker-compose.ops.yml` runs Prometheus (30 days of data), Alertmanager, Grafana and the Blackbox exporter. They run on the app VPS and join the app stack's Docker network:

```sh
openssl rand -hex 32 | tr -d '\n' > deploy/env/metrics_token     # the same value as METRICS_TOKEN in api.env
chmod 400 deploy/env/metrics_token
cp deploy/env/grafana.env.example deploy/env/grafana.env          # admin password
# deploy/env/alertmanager/smtp_password and chat_webhook_url (deploy/env/alertmanager/README.md)
# Set the private IPs in deploy/monitoring/prometheus/targets/*.yml and the domain in probes-*.yml.
docker compose -f docker-compose.ops.yml --env-file deploy/env/compose.env up -d
```

Set the alert email addresses in `deploy/monitoring/alertmanager/alertmanager.yml`. The UIs listen on 127.0.0.1 only. Reach them through an SSH tunnel:

```sh
ssh -L 3000:127.0.0.1:3000 -L 9090:127.0.0.1:9090 -L 9093:127.0.0.1:9093 deploy@app-vps
```

Grafana provisions the Prometheus data source and the **Quran Class overview** dashboard. It shows:

- availability;
- traffic, error rate and P95 latency against the 500 ms target;
- the slowest routes;
- outbox backlog;
- job failures and the time since each job's last success;
- PostgreSQL connections;
- backup age;
- LiveKit webhooks;
- host CPU, memory, disk and media VPS network.

### Alerts

Rules are in `deploy/monitoring/prometheus/rules/quranclass.yml`.

- **page** alerts go to the chat webhook and email, and repeat hourly.
- **ticket** alerts go to email every 4 hours.

| Alert | Severity | Fires when | First check |
|---|---|---|---|
| ApiDown | page | Prometheus cannot scrape the API for 2 min | `docker compose ps api`, `logs api` |
| WorkerDown | page | Worker metrics unreachable for 3 min | `logs worker`. Jobs and outbox stop while it is down |
| KeycloakDown | page | Keycloak unreachable for 2 min | `logs keycloak`, database reachability |
| LiveKitDown | page | LiveKit metrics unreachable for 1 min | Media VPS, `logs livekit` |
| PublicEndpointDown | page | A public URL fails from Blackbox for 2 min | Cloudflare status, nginx logs |
| TurnTlsUnreachable | page | TLS handshake on `turn.DOMAIN:443` fails for 5 min | Caddy logs, certificate, media firewall |
| CertificateExpiresSoon | ticket | A probed certificate expires in under 14 days | Caddy renewal on media; the Origin CA certificate on app |
| ApiHighErrorRate | page | Over 2% of API responses are 5xx for 5 min | Sentry, recent deploy, then roll back |
| ApiSlowP95 | ticket | API P95 over 500 ms for 15 min | Slowest routes panel, `pg_stat_statements` |
| LiveKitWebhooksFailing | page | Non-2xx webhook responses for 10 min | Attendance stops updating. API logs, `LIVEKIT_API_KEY` match |
| OutboxBacklog | page | Oldest pending event older than 5 min | Worker health, `outbox_events` errors |
| OutboxEventsFailed | ticket | Events out of attempts | `select type, last_error from outbox_events where attempts >= 10`. Fix, then reset `attempts` |
| JobFailing | ticket | A job failed more than 3 times in 15 min | Sentry, worker logs |
| JobStalled | page | A job has not succeeded for 3 intervals | Worker health, database locks |
| PostgresDown | page | PostgreSQL exporter reports down for 1 min | db VPS |
| PostgresConnectionsHigh | ticket | Over 80% of `max_connections` | Connection leaks, pool sizes |
| BackupTooOld | page | No completed backup for 26 h | `backup-postgres.sh info`, `/var/log/quranclass-backup.log` |
| BackupStanzaError | page | pgBackRest reports a stanza error | `pgbackrest check`, bucket credentials |
| DiskAlmostFull | page | Under 10% free on a host | WAL spool, Docker images (`docker system df`) |
| MemoryPressure | ticket | Under 10% memory available | Container limits, PostgreSQL settings |
| CpuSaturated | ticket | CPU over 90% for 15 min | Load source, scale up |

Test the delivery path after setup: `docker compose -f docker-compose.ops.yml exec alertmanager amtool alert add test severity=page --annotation=summary=test`.

## 5. Uptime monitoring

Prometheus cannot report its own host going down. Add an external monitor, for example UptimeRobot, Better Stack or Cloudflare Health Checks, that checks every minute from outside:

- `https://www.DOMAIN/en`, expecting 200;
- `https://api.DOMAIN/health/ready`, expecting 200;
- `https://auth.DOMAIN/realms/quranclass/.well-known/openid-configuration`, expecting 200;
- `https://rtc.DOMAIN/`, expecting 200;
- Prometheus itself, through a dead-man's-switch heartbeat. Add an always-firing rule routed to the monitor's heartbeat URL, if the monitor supports it.

Alert by SMS or phone to the on-call person. Publish a status page if the monitor offers one.

## 6. Logs

- **API and worker:** structured JSON from pino, one line per request. Each line carries the request ID (`X-Request-Id`, also set by nginx), so a portal error can be traced to its API call. Sensitive fields are redacted by the logger configuration.
- **nginx:** JSON access logs with the visitor IP, host, status, upstream and timings.
- **Retention:** every container logs to Docker's `json-file` driver, at most 5 files of 20 MB per container (`x-logging` in the compose files). Read logs with `docker compose ... logs -f --since 1h api`.
- **Central logs** (recommended after launch): run Grafana Alloy or Promtail on each host and ship container logs to Loki, or to a hosted service such as Grafana Cloud or Better Stack. Then search across machines and keep 30 days. Do not ship request bodies. The logs already exclude them, but check any new log line that includes user input.
- **Audit:** the business audit log is in the database (`/admin/audit`), not in container logs. It is kept according to the retention settings.

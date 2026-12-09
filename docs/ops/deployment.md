# Deployment runbook

Production stage 1 runs on three VPSs with Docker Compose (PRD §29, §37; ARCHITECTURE §12). Staging runs the same images and compose file on two smaller VPSs.

## 1. Topology

| Machine | Profile | Runs | Faces the internet |
|---|---|---|---|
| app VPS | `app` | nginx, portal, api, worker, Keycloak, ClamAV, node-exporter; optionally the ops stack | 80, 443 from Cloudflare only |
| db VPS | `db` | PostgreSQL 18 (databases `quranclass` and `keycloak`), pgBackRest, postgres and pgBackRest exporters | nothing |
| media VPS | `media` | LiveKit (embedded TURN), Caddy with layer4 for TLS | 80, 443/tcp, 3478/udp, 7881/tcp, 50000-60000/udp |
| Object storage | none | uploads bucket, backup bucket, replica bucket | provider endpoint |

The machines talk over the provider's private network (`10.0.0.0/24` in the examples). PostgreSQL, the exporters and LiveKit's API are reachable only there.

Suggested starting sizes: app 8 vCPU / 16 GB, db 6 vCPU / 16 GB with NVMe (the PostgreSQL settings in `deploy/postgres/postgresql.conf` assume 16 GB), media 8 vCPU / 16 GB with at least 1 Gbit/s. Size media from a load test (docs/MEDIA.md).

### Hostnames

| Host | Points to | Cloudflare | Served by |
|---|---|---|---|
| `www.DOMAIN` | app VPS | proxied | portal (canonical address, `NEXTAUTH_URL`) |
| `DOMAIN`, `app.DOMAIN`, `admin.DOMAIN` | app VPS | proxied | nginx redirect to `www.` (same path) |
| `api.DOMAIN` | app VPS | proxied | api |
| `auth.DOMAIN` | app VPS | proxied | Keycloak (master realm blocked) |
| `rtc.DOMAIN` | media VPS | DNS only | Caddy, then LiveKit signalling |
| `turn.DOMAIN` | media VPS | DNS only | Caddy (TLS), then LiveKit TURN |

`app.` and `admin.` redirect because the portal serves all areas from one origin with one session cookie: `/app/...` and `/admin/...` on `www.`. Admin paths can be limited to office or VPN addresses in `deploy/nginx/snippets/admin-allowlist.conf`.

## 2. Provisioning a machine

On each VPS (Ubuntu 24.04 LTS):

1. Install Docker Engine and the compose plugin from Docker's apt repository. Enable unattended security upgrades.
2. Create a `deploy` user in the `docker` group. Allow SSH with keys only (`PasswordAuthentication no`, `PermitRootLogin no`).
3. Attach the machine to the provider's private network and note its private address.
4. Clone the backend repository to `/opt/quranclass` with a read-only deploy key. Production runs from a detached commit, set by `scripts/ops/deploy.sh`.
5. Copy `deploy/env/compose.env.example` to `deploy/env/compose.env`. Set `HOST_PRIVATE_IP` to this machine's private address.
6. Apply the firewall (section 3).
7. On the app VPS, log in to the registry with a token that can only read packages: `docker login ghcr.io -u <user>`.

## 3. Firewall and private network

Set the rules in two places: the provider's cloud firewall, which drops traffic before it reaches the host, and the host firewall:

```sh
sudo ADMIN_SSH_CIDR=203.0.113.7/32 PRIVATE_CIDR=10.0.0.0/24 scripts/ops/firewall.sh app   # or db, media
```

| Machine | Allow from the internet | Allow from the private network |
|---|---|---|
| all | 22/tcp from `ADMIN_SSH_CIDR` only | everything |
| app | 80, 443/tcp from Cloudflare's ranges only | |
| db | none | 5432 (PostgreSQL), 9187, 9854, 9100 (exporters) |
| media | 80/tcp (ACME), 443/tcp, 3478/udp, 7881/tcp, 50000-60000/udp | 7880 (LiveKit API, from the api), 6789 (LiveKit metrics), 9100 |

Docker-published ports bypass ufw. The db stack binds to the private address and the media stack uses host networking, so ufw covers them. On the app VPS nginx publishes 80 and 443, so `firewall.sh app` filters them in the `DOCKER-USER` chain against the Cloudflare ranges. Those iptables rules do not survive a reboot: add the `@reboot` line from the script header to root's crontab. Keep the TURN relay range (30000-40000/udp) closed.

Refresh Cloudflare's ranges monthly with `scripts/ops/update-cloudflare-ips.sh --firewall`, then commit the updated nginx snippet.

## 4. Cloudflare

- **SSL/TLS:** mode *Full (strict)*. The app VPS presents a Cloudflare Origin CA certificate (`deploy/tls/README.md`). Minimum TLS 1.2, HSTS set by the origin.
- **Authenticated Origin Pulls** (optional): turn it on in Cloudflare and uncomment the two lines in `deploy/nginx/snippets/tls-origin.conf`. The origin then rejects requests that did not come through Cloudflare.
- **Proxied hosts:** `www`, the apex, `app`, `admin`, `api`, `auth`. WebSockets on. **DNS only:** `rtc`, `turn`. Cloudflare's proxy does not carry TURN or WebRTC media.
- **Caching:** cache only `/_next/static/*` on `www.`. Bypass the cache for everything else, including `api.` and `auth.`.
- **WAF:**
  - Turn on the managed ruleset and the OWASP core ruleset, starting at the default sensitivity. Watch for false positives on `api.` uploads before raising it.
  - Add rate-limiting rules for sign-in (`auth.DOMAIN/realms/quranclass/login-actions/*`), phone codes (`api.DOMAIN/api/v1/me/phone/verification*`) and the contact form (`POST api.DOMAIN/api/v1/contact`). For example: 20 requests per minute per IP, then block for 10 minutes.
  - Turn on Bot Fight Mode for `www.` only, so it does not block the API.
- **During an attack:** turn on *Under Attack* mode for `www.` and `auth.`. `api.` serves the portal's server, so add a WAF skip rule for the app VPS's own IP first.

nginx also rate-limits each host by visitor IP (`deploy/nginx/app/http/00-common.conf.template`), using `CF-Connecting-IP` from Cloudflare addresses only (`snippets/cloudflare-real-ip.conf`). The API applies its own per-user limits on top.

## 5. Secrets

No secret is committed. Every secret lives in a root-readable file under `deploy/env/` (mode 600) on the machine that needs it, and in the team password manager.

| Secret | File | Generate | Rotation |
|---|---|---|---|
| PostgreSQL superuser and role passwords | `postgres.env`, then `api.env`, `migrate.env`, `keycloak.env`, `postgres-exporter.env` | `openssl rand -base64 32` | `ALTER ROLE ... PASSWORD`, update the env files, restart the clients |
| pgBackRest repo key and cipher pass | `pgbackrest.env` | bucket key from the provider; `openssl rand -base64 48` | Never change the cipher pass of an existing repo; to change it, start a new repo path |
| Logical dump passphrase | `logical-dump.env` | `openssl rand -base64 48` | Any time; keep the old one until its dumps expire |
| Field encryption keys (`FIELD_ENCRYPTION_KEYS`, `FIELD_INDEX_KEY`) | `api.env` | as described in `.env.production.example` | Add a new key first in the list, keep old keys for decryption. Never change `FIELD_INDEX_KEY` without re-indexing |
| `PORTAL_PROXY_SECRET` | `api.env`, `portal.env` | `openssl rand -base64 48` | Change both, restart portal and api together |
| `NEXTAUTH_SECRET` | `portal.env` | `openssl rand -base64 32` | Change, restart portal. Everyone is signed out |
| Keycloak client secrets | `keycloak-realm.env`, `api.env`, `portal.env` | `openssl rand -base64 32` | Regenerate in the admin console, update the env files |
| Keycloak bootstrap admin | `keycloak.env` | `openssl rand -base64 24` | Delete the bootstrap account after creating named admins |
| LiveKit key pair | `livekit.env`, `api.env` | `docker run --rm livekit/livekit-server generate-keys` | Add a second pair to `LIVEKIT_KEYS`, switch the api, remove the old pair |
| `METRICS_TOKEN` | `api.env`, `deploy/env/metrics_token` | `openssl rand -hex 32` | Change both, restart api and worker, then Prometheus |
| S3 access keys | `api.env`, `pgbackrest.env`, `storage-replica.env` | provider console, one key per use, limited to its bucket | Yearly, or when someone with access leaves |
| SMTP, Twilio, Sentry DSN | `api.env`, `keycloak-realm.env`, `alertmanager/` | provider consoles | When someone with access leaves |
| Grafana admin | `grafana.env` | `openssl rand -base64 24` | Any time |

Losing `FIELD_ENCRYPTION_KEYS`, the pgBackRest cipher pass or the dump passphrase makes encrypted data unreadable. Keep them in two separate places (backup-and-restore.md, "Key escrow").

## 6. Environment files

`deploy/env/README.md` lists every file, the machine that needs it and its template. In short:

```sh
cp .env.production.example deploy/env/api.env       # app VPS (staging: .env.staging.example)
cp deploy/env/portal.env.example deploy/env/portal.env
# ... one copy per file in deploy/env/README.md, then:
chmod 600 deploy/env/*.env
```

The API validates its configuration at start (`src/config/env.ts`) and exits with the names of the missing or invalid values. The portal validates on first request.

## 7. First deploy

Order: db, then media, then app.

### 7.1 Database VPS

```sh
cp deploy/env/postgres.env.example deploy/env/postgres.env            # set every password
cp deploy/env/pgbackrest.env.example deploy/env/pgbackrest.env        # bucket, keys, cipher pass
cp deploy/env/postgres-exporter.env.example deploy/env/postgres-exporter.env
# Set the private subnet in deploy/postgres/pg_hba.conf if it is not 10.0.0.0/24.
docker compose -f docker-compose.prod.yml --env-file deploy/env/compose.env --profile db up -d
scripts/ops/backup-postgres.sh init        # creates the pgBackRest stanza, checks archiving, takes the first full backup
sudo cp deploy/postgres/backup.cron /etc/cron.d/quranclass-backup
```

On first start, `deploy/postgres/init/01-roles-and-databases.sh` creates the roles and databases:

| Role | Use |
|---|---|
| `quranclass_owner` | Owns the `quranclass` schema; used only by migrations (`migrate.env`) |
| `quranclass_app` | Read and write data, no DDL; used by api and worker (`api.env`) |
| `keycloak` | Owns the `keycloak` database |
| `monitoring` | `pg_monitor` for the exporter |

For a manual SQL session, tunnel in rather than opening the port: `ssh -L 5432:10.0.0.3:5432 deploy@app-vps`, then connect to `localhost:5432` as `quranclass_app`. Use the owner role only for planned maintenance.

### 7.2 Media VPS

```sh
cp deploy/env/livekit.env.example deploy/env/livekit.env     # LIVEKIT_KEYS, the same pair as the api
scripts/ops/render-livekit-config.sh                          # writes deploy/livekit/rendered/{livekit,caddy}.yaml
docker compose -f docker-compose.prod.yml --env-file deploy/env/compose.env --profile media up -d
```

Create the DNS records `rtc.` and `turn.` (DNS only) before starting, so Caddy can obtain certificates. Check from a browser with the classroom's pre-join network check (docs/MEDIA.md).

### 7.3 Keycloak realm

On the app VPS, render the production realm from the development realm and the production overlay:

```sh
cp deploy/env/keycloak-realm.env.example deploy/env/keycloak-realm.env   # domain, SMTP, client secrets
node scripts/ops/render-keycloak-realm.mjs --env-file deploy/env/keycloak-realm.env \
  --out deploy/keycloak/rendered/quranclass-realm.json
```

The script refuses to write a realm that still contains development values. Keycloak imports it on first start only. Later changes go through the admin console or a partial import, never a re-import.

The admin console's master realm is blocked at nginx. Reach it through an SSH tunnel to the container's local port:

```sh
ssh -L 8180:127.0.0.1:8180 deploy@app-vps
# open http://localhost:8180/admin/ and sign in with the bootstrap admin from keycloak.env
```

Create named admin accounts with OTP in the master realm, then delete the bootstrap admin. Copy the `quranclass-backend` client's secret into `api.env` (`KEYCLOAK_ADMIN_CLIENT_SECRET`) and the portal client's into `portal.env` if you did not set them in `keycloak-realm.env`. Staff MFA is enforced by the API (`STAFF_MFA_REQUIRED`).

### 7.4 App VPS

```sh
# Env files: api.env, portal.env, migrate.env, keycloak.env, plus deploy/env/metrics_token.
# TLS: deploy/tls/origin.pem and origin.key (deploy/tls/README.md).
scripts/ops/deploy.sh <backend-commit-sha> <portal-commit-sha>
docker compose -f docker-compose.prod.yml --env-file deploy/env/compose.env --profile app up -d
```

`deploy.sh` runs the migrations, then starts the API, worker and portal and waits for their health checks. Then check:

- `https://www.DOMAIN/en` loads, and sign-in round-trips through `auth.DOMAIN`.
- `https://api.DOMAIN/health/ready` returns `{"status":"ok",...}`.
- The first super admin: the API grants `super_admin` to addresses in `BOOTSTRAP_SUPER_ADMIN_EMAILS` on their first sign-in. Empty the variable afterwards.
- Start the ops stack (observability.md) and confirm every Prometheus target is up.

## 8. CI/CD

| Workflow | Repository | Runs |
|---|---|---|
| `CI` (`.github/workflows/ci.yml`) | backend | On every push and pull request: format, lint, typecheck, unit tests, `prisma migrate deploy` against PostgreSQL 18, schema drift check, ERD check, build. On `main`: pushes `quranclass-api:<sha>`, `quranclass-migrate:<sha>` and `quranclass-postgres:18` to GHCR |
| `CI` | portal | Format, lint, typecheck, production build. On `main`: pushes `quranclass-portal:<sha>` |
| `Deploy` (`.github/workflows/deploy.yml`) | backend | Manual. Deploys or rolls back an environment over SSH |

Make the `verify` job a required check on `main` in both repositories.

The drift check fails when `prisma/schema` changed without a migration. Create the migration locally (`pnpm db:migrate --name ...`) and commit it. The ERD check fails when the schema changed without `pnpm docs:erd`.

Deploy workflow setup, per GitHub environment (`staging`, `production`):

- **Secrets:**
  - `DEPLOY_SSH_KEY`: private key of the `deploy` user, unique to this use.
  - `DEPLOY_KNOWN_HOSTS`: the host's `ssh-keyscan` line, compared by hand with the server's fingerprint.
- **Variables:**
  - `DEPLOY_HOST`, `DEPLOY_USER`;
  - `DEPLOY_PATH`, if the checkout is not at `/opt/quranclass`.
- **Protection:** required reviewers on `production`.
- **Portal repository variable:** `NEXT_PUBLIC_SENTRY_DSN`, optional. It is built into the browser bundle.

## 9. Routine deploy

1. Merge to `main` in either repository, and wait for its CI to push the images.
2. Run **Deploy** from the backend repository's Actions tab:
   - environment;
   - action `deploy`;
   - `api_sha` (empty means the selected branch head);
   - `portal_sha`: the full commit SHAs whose images exist.
3. The server checks out the backend commit, then runs `scripts/ops/deploy.sh`:
   1. It pulls the images and runs `prisma migrate deploy`.
   2. It restarts the api, waits for it to be healthy, then restarts the worker and portal.
   3. If nginx configuration changed, it recreates nginx.
4. Deploy staging first, then the same SHAs to production.

If any step fails, `deploy.sh` starts the previous images again and the workflow fails.

### Migrations must keep the previous release working

Migrations run forward only, before the new API starts. While the new version is rolling out, and after a rollback, the previous release runs against the new schema. So every migration must be backward compatible (expand, then contract):

- Add columns as nullable or with a default. Add tables freely.
- Rename or drop over two releases: release N adds the new column and writes both, release N+1 stops using the old one, and a later release drops it.
- Large backfills run as a job, not inside the migration.
- An index on a large table: write the migration with `CREATE INDEX CONCURRENTLY` by hand.

## 10. Rollback

- **Application:** run **Deploy** with action `rollback`, or on the server run `scripts/ops/rollback.sh`. It checks out the previous commit and starts the previous api, worker and portal images, recorded in `deploy/env/.deploy/previous`. If nginx configuration differs, it recreates nginx. The database is not touched.
- **Database:** never roll a migration back by hand in production. If a migration damaged data, restore to just before it (backup-and-restore.md, "Point-in-time restore"), then deploy the previous release.
- **Edge config only:** `git checkout <previous-commit> -- deploy/nginx`, then `docker compose ... exec nginx nginx -s reload`.

## 11. Staging

Staging runs the app and db profiles on one VPS, and the media profile on a second, small VPS. nginx and Caddy both need ports 80 and 443, so they cannot share a machine with one public IP.

```sh
# staging app VPS
docker compose -f docker-compose.prod.yml --env-file deploy/env/compose.env --profile app --profile db up -d
# staging media VPS
docker compose -f docker-compose.prod.yml --env-file deploy/env/compose.env --profile media up -d
```

- **Env files:** start from `.env.staging.example`. It uses a separate apex (`quranclass-staging.example`), because Cloudflare's free certificate covers one subdomain level only.
- **Addresses:** set `APP_PRIVATE_IP` and `DB_PRIVATE_IP` to the first VPS's private address, and `MEDIA_PRIVATE_IP` to the second's.
- **Data:**
  - Use separate buckets and separate Keycloak client secrets.
  - Never use a copy of production data unless it is anonymized.
  - Set `SMS_PROVIDER=log` unless the test needs real messages.
- **Backups:** keep a staging backup repo too, so the restore drill can run there before production.

## 12. Image versions

The first-party images are tagged by commit SHA. Third-party images are set in `compose.env` and the compose files. Before launch, replace every `latest` with a version tested on staging. Then update them deliberately, staging first:

| Image | Setting |
|---|---|
| Keycloak | `KEYCLOAK_VERSION` (26.8) |
| LiveKit | `LIVEKIT_VERSION` |
| Caddy with layer4 | `CADDY_L4_VERSION` |
| pgBackRest exporter | `PGBACKREST_EXPORTER_VERSION` |
| PostgreSQL | `deploy/postgres/Dockerfile` (`postgres:18`) |
| Prometheus, Alertmanager, Grafana, exporters | `docker-compose.ops.yml`, `docker-compose.prod.yml` (pinned) |
| AWS CLI, rclone (backup scripts) | `AWS_CLI_VERSION`, `RCLONE_VERSION` environment variables |

## 13. Scaling notes

- The API and worker are separate containers from one image. Run more API containers behind nginx when CPU-bound. Rate-limit counters are kept in memory per API process, so they need a shared store first (integrations.md, "Redis").
- Jobs run in the worker only (`RUN_JOBS=true`). Each job is safe to run on several processes.
- PostgreSQL scales up first. Add a streaming replica with pgBackRest for read-heavy reports when needed.
- LiveKit scales out with Redis between nodes (docs/MEDIA.md).

# Quran Class API

Backend for Quran Class, a Quran learning platform and Ustad marketplace. It is a NestJS modular monolith on PostgreSQL (Prisma), with Keycloak for identity and LiveKit for live classes. The product requirements are in the PRD v1.0; how this code meets them is in [docs/PRD-ALIGNMENT.md](docs/PRD-ALIGNMENT.md), and the design is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

The portal (Next.js) lives in the separate `quranclass_portal` repository.

## Documentation

- [docs/ops/](docs/ops/README.md): deployment runbook, backup and restore (DR), observability, integrations, security headers
- [docs/guides/](docs/guides/README.md): user guides for students, parents, Ustads and admins
- [docs/ERD.md](docs/ERD.md): database diagram, generated with `pnpm docs:erd`
- [docs/MEDIA.md](docs/MEDIA.md): LiveKit and TURN

## Requirements

- Node.js 26 and pnpm 12
- Docker, for PostgreSQL, Keycloak, Mailpit, LiveKit, Redis and S3-compatible object storage

## Run it locally

1. Copy the environment file and generate the two encryption keys it leaves empty:

   ```sh
   cp .env.example .env
   echo "FIELD_ENCRYPTION_KEYS=v1:$(openssl rand -base64 32)"
   echo "FIELD_INDEX_KEY=$(openssl rand -base64 32)"
   ```

   Paste the printed lines into `.env`. Keep these keys out of the repository; losing them makes encrypted fields unreadable.

2. Start the services:

   ```sh
   docker compose up -d
   ```

   | Service | Address |
   |---|---|
   | PostgreSQL | `localhost:5434` |
   | Keycloak | http://localhost:8180 (admin console: `admin` / `admin`) |
   | Mailpit inbox | http://localhost:8026 (SMTP on `localhost:1026`) |
   | Object storage console | http://localhost:9011 |
   | LiveKit | `ws://localhost:7880` |

   Keycloak imports the `quranclass` realm from `docker/keycloak/import/` on first start.

3. Install dependencies and apply the migrations:

   ```sh
   pnpm install
   pnpm db:deploy
   ```

4. Start the API:

   ```sh
   pnpm start:dev
   ```

   The API listens on http://localhost:4000/api/v1. OpenAPI documentation is at http://localhost:4000/api/docs.

Reference data loads on start: roles and permissions, default packages, FAQs, and Quran metadata (114 surahs and 30 juz, without Quranic text). Settings use their PRD defaults until staff change them. The first user who signs in with an address in `BOOTSTRAP_SUPER_ADMIN_EMAILS` becomes super admin.

## Background jobs

Domain events go through a transactional outbox in PostgreSQL. Recurring jobs (outbox delivery, request and hold expiry, renewals, attendance, earnings release, reminders, notifications) run in any process started with `RUN_JOBS=true`. Every job is safe to run in several processes at once.

- **Development:** keep `RUN_JOBS=true` in `.env`; the API runs the jobs itself.
- **Production:** run the API with `RUN_JOBS=false` and a separate worker with `node dist/worker.js`.

## Security services

- **SMS.** `SMS_PROVIDER=log` prints phone codes to the API log. `SMS_PROVIDER=twilio` sends them through Twilio's REST API; set the `TWILIO_*` variables (see `.env.example`). Twilio posts delivery updates to `POST /api/v1/webhooks/twilio/sms-status` on `API_PUBLIC_URL`; the API checks the `X-Twilio-Signature` with the auth token and records failures in `delivery_logs`.
- **Malware scanning.** Start ClamAV with `docker compose --profile scan up -d clamav` and set `FILE_SCAN_MODE=clamav`. The first start downloads signatures (a few minutes; the container is healthy when clamd answers). The `storage.scan-uploads` job streams each pending upload to clamd. Infected files are deleted, marked `INFECTED`, and reported to the uploader and to staff as a security alert. Production refuses to start with `FILE_SCAN_MODE=skip`.
- **Client IP.** Set the same `PORTAL_PROXY_SECRET` (32+ characters) in the API and the portal. The portal then forwards each visitor's IP, so rate limits and security events see the visitor, not the portal server.
- **Security events and alerts.** Failed phone codes, refused access, duplicate CNICs, bad webhook signatures, infected files and Keycloak sign-in failures are written to `security_events`. The `security.alerts` job emails staff with `audit.read` when the thresholds in the `security.*` settings are passed. Staff see the events at `/admin/audit/security` in the portal (`GET /api/v1/admin/security/events`).
- **Audit hash chain.** Each audit entry is linked into a SHA-256 chain (`audit_chain`) within a minute; the whole chain is checked every six hours and on demand (`POST /api/v1/admin/security/audit-integrity/verify`). A broken chain raises a staff alert.
- **Data retention.** The `retention.*` settings delete phone-code records, message text in delivery logs, security events and rejected applicants' files after a number of days. All default to 0 (keep forever): the periods are a business and legal decision still to be made.

### Keycloak theme, hardening and Google sign-in

The realm import (`docker/keycloak/import/quranclass-realm.json`) sets English and Urdu, the `quranclass` login and email theme (`docker/keycloak/themes/quranclass`, Urdu pages right-to-left), the password policy, token lifespans and sign-in error events. Keycloak only imports a realm that does not exist yet, so apply the same settings to an existing dev realm with:

```sh
node scripts/dev/kc-apply-hardening.mjs
```

A container started before the theme mount existed needs the theme copied in first: `docker cp docker/keycloak/themes/quranclass quranclass-keycloak-1:/opt/keycloak/themes/`. The Urdu theme text is a first pass and needs review by a native speaker.

Google sign-in needs a Google OAuth client (Google Cloud console, web application) with the redirect URI `http://localhost:8180/realms/quranclass/broker/google/endpoint` (use the production Keycloak host there). Then run:

```sh
GOOGLE_CLIENT_ID=... GOOGLE_CLIENT_SECRET=... node scripts/dev/kc-apply-hardening.mjs
```

The script creates the `google` identity provider with trusted email (the API refuses unverified addresses) and imports name and email on first sign-in. The Keycloak sign-in page then shows a Google button.

## Checks

```sh
pnpm typecheck
pnpm lint
pnpm test
pnpm format:check
pnpm test:e2e
```

## API integration tests

`pnpm test:e2e` boots the real `AppModule` (configured by `configureApp`, as in `main.ts`) and calls it over HTTP with Supertest. It needs Docker and nothing else: no Keycloak, Redis, object storage, LiveKit or mail server.

- `test/support/global-setup.ts` starts a throwaway `postgres:18-alpine` with Testcontainers and runs `prisma migrate deploy` once into a template database. Each spec file clones the template, so files never share rows. The container is removed when the run ends; it never touches the development databases.
- Access tokens are signed in the test with a fresh RS256 key. The app verifies them against a local key set that replaces the Keycloak JWKS provider (`JWT_KEY_SET`). Users are provisioned by their first `GET /me`, as on a real first login, and roles are granted in the database.
- `test/support/env.ts` sets every environment variable, so a local `.env` does not change the run. Set `E2E_LOG_LEVEL=error` to see the API's error logs.

Specs live in `test/*.e2e-spec.ts` and run one file at a time. Shared helpers (app factory, tokens, seed data) are in `test/support/`.

## End-to-end scripts (development only)

`scripts/dev/` drives the real API, Keycloak, PostgreSQL, object storage and LiveKit webhooks. The scripts use development credentials and edit the development database directly, for example to move a class to the current time. Never point them at staging or production.

Run them in this order with the API running and `RUN_JOBS=true`:

1. `node scripts/dev/kc-users.mjs` creates verified test users in Keycloak (password `Test@12345`).
2. `API_LOG=<path to the API log> node scripts/dev/e2e-onboarding.mjs` registers the student, parent and child, and takes the Ustad through application, interview and approval. It reads OTP codes from the API log. It expects users who have not onboarded yet, so run it once per fresh database.
3. `node scripts/dev/e2e-product.mjs` (API started with `ATTENDANCE_RECONCILE=false`, because the class is simulated with webhooks) goes through booking, payment, class, attendance, assessment, earnings, payout, cancellation and refund. It also covers support, notifications, reviews, certificates, reports and staff.

Each script ends with `ALL PASSED` or a failure count. The product script picks new class times on each run, so it can be repeated.

## Importing Mushaf text

Quranic text is never typed or seeded by hand. Until a licensed edition is imported and verified, the learner reader shows that the text is not yet available.

1. Get the dataset from a licensed source as JSON: `{ edition, pages, ayahs }`, as described in `src/modules/learning/domain/mushaf-dataset.ts`. The edition names its source and licence.
2. Check it: `node scripts/quran/import-mushaf.ts --file <dataset.json> --dry-run`. The script compares it with the Hafs count (6,236 ayahs, surah totals, Juz starts, contiguous pages) and lists up to 50 problems.
3. Write the SQL: `node scripts/quran/import-mushaf.ts --file <dataset.json> --out <edition.sql>`. Add `--replace` to replace an edition with the same key; the new copy must be verified again.
4. Apply it: `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f <edition.sql>`. The edition is `IMPORTED`.
5. An academic supervisor checks it and verifies it under Admin → Mushaf editions. Only verified editions are served to learners.

## Layout

```
src/
  common/          auth, errors, HTTP helpers, time zones, event types
  config/          validated environment
  infrastructure/  Prisma, outbox events, jobs, LiveKit, mail, numbering
  modules/         one folder per business module (identity, teachers,
                   students, scheduling, catalog, booking, finance, classes,
                   learning, notifications, support, cms, reviews, reporting,
                   settings, audit, storage)
prisma/
  schema/          one Prisma file per module
  migrations/      SQL migrations, including constraints Prisma cannot express
```

Modules talk to each other only through their `index.ts` facades and through domain events.

# Quran Class API

Backend for Quran Class, a Quran learning platform and Ustad marketplace. It is a NestJS modular monolith on PostgreSQL (Prisma), with Keycloak for identity and LiveKit for live classes. The product requirements are in the PRD v1.0; how this code meets them is in [docs/PRD-ALIGNMENT.md](docs/PRD-ALIGNMENT.md), and the design is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

The portal (Next.js) lives in the separate `quranclass_portal` repository.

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

## Checks

```sh
pnpm typecheck
pnpm lint
pnpm test
pnpm format:check
```

## End-to-end scripts (development only)

`scripts/dev/` drives the real API, Keycloak, PostgreSQL, object storage and LiveKit webhooks. The scripts use development credentials and edit the development database directly, for example to move a class to the current time. Never point them at staging or production.

Run them in this order with the API running and `RUN_JOBS=true`:

1. `node scripts/dev/kc-users.mjs` creates verified test users in Keycloak (password `Test@12345`).
2. `API_LOG=<path to the API log> node scripts/dev/e2e-onboarding.mjs` registers the student, parent and child, and takes the Ustad through application, interview and approval. It reads OTP codes from the API log. It expects users who have not onboarded yet, so run it once per fresh database.
3. `node scripts/dev/e2e-product.mjs` goes through booking, payment, class, attendance, assessment, earnings, payout, cancellation and refund. It also covers support, notifications, reviews, certificates, reports and staff.

Each script ends with `ALL PASSED` or a failure count. The product script picks new class times on each run, so it can be repeated.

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

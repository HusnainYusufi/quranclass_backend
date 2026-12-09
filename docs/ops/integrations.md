# Integrations

Outside services the platform depends on, the settings for each, and how to check them. Every setting goes in `deploy/env/api.env` unless noted. The API checks the values at start (`src/config/env.ts`) and refuses to start with a clear message when a required one is missing.

## SMS: Twilio

SMS carries phone verification codes and class reminders.

| Setting                                       | Value                                                                                                         |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `SMS_PROVIDER`                                | `twilio` in production; `log` writes the message to the log instead (development, staging without real sends) |
| `TWILIO_ACCOUNT_SID`                          | `AC...`                                                                                                       |
| `TWILIO_AUTH_TOKEN`                           | Required. It also verifies the signature on delivery callbacks                                                |
| `TWILIO_API_KEY_SID`, `TWILIO_API_KEY_SECRET` | Optional, both or neither. An API key sends messages, so the auth token is used only to check callbacks       |
| `TWILIO_MESSAGING_SERVICE_SID`                | Preferred sender: a Messaging Service (`MG...`) that holds the number or alphanumeric sender ID               |
| `TWILIO_FROM`                                 | Alternative to the Messaging Service: a number or an alphanumeric sender ID                                   |

Leave unused optional values commented out, not blank.

Setup:

1. Create a Messaging Service in the Twilio console. For Pakistan, register an alphanumeric sender ID (for example `QURANCLASS`). Unregistered senders are often filtered by Pakistani carriers.
2. Turn on Geo Permissions for Pakistan and for every country where families live.
3. Delivery reports: the API sets each message's status callback to `https://api.DOMAIN/api/v1/webhooks/twilio/sms-status`, built from `API_PUBLIC_URL`. Twilio signs each callback for that exact URL, so `API_PUBLIC_URL` must be the public address, as Twilio sees it.
4. Set a spending limit and a usage alert in the Twilio console. The API rate-limits code requests per user, and Cloudflare per IP (deployment.md §4).

To check: register with a test number on staging, then look for the delivered status in the notification log.

## Email: SMTP

Two senders use SMTP: the API (notifications) and Keycloak (password reset, email verification).

| Setting                                                                                          | Where                | Value                                                                                                                                   |
| ------------------------------------------------------------------------------------------------ | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `MAIL_PROVIDER`                                                                                  | `api.env`            | `smtp`, or `log` to only log messages                                                                                                   |
| `SMTP_URL`                                                                                       | `api.env`            | `smtps://user:password@smtp.example.com:465`, or `smtp://...:587`, which upgrades to TLS. URL-encode special characters in the password |
| `MAIL_FROM`                                                                                      | `api.env`            | `Quran Class <no-reply@DOMAIN>`                                                                                                         |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`, `SMTP_STARTTLS`, `SMTP_SSL` | `keycloak-realm.env` | The same provider, used when the realm is rendered                                                                                      |

Use a transactional provider, for example Amazon SES, Postmark, Brevo or Mailgun, with a sending domain you control. Publish SPF, DKIM and a DMARC record (`p=quarantine` once reports are clean). Without them, Gmail and Outlook will junk the messages.

To check: trigger a password reset on staging, and send a test notification from the admin area.

## Malware scanning: ClamAV

Every upload is scanned before anyone can open it: documents, payment proofs and CMS media. A job (`storage.scan-uploads`) sends each new file to clamd. Files stay unusable (`PENDING_SCAN`) until clamd reports them clean. Infected files are deleted from the bucket, marked `INFECTED`, and recorded as a security event.

| Setting                      | Value                                                                                                       |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `FILE_SCAN_MODE`             | `clamav` (default and required in production); `skip` marks files clean without scanning (development only) |
| `CLAMAV_HOST`, `CLAMAV_PORT` | `clamav`, `3310` (the `clamav` service in `docker-compose.prod.yml`)                                        |
| `CLAMAV_TIMEOUT_MS`          | `120000`                                                                                                    |

The `clamav` container updates its signatures itself (freshclam) and needs about 3 GB of memory. On a fresh start it takes several minutes to load the signatures. Until then, uploads stay in `PENDING_SCAN` and are scanned when it is ready.

To check: upload the EICAR test file on staging. It must be rejected.

## Video: LiveKit and TURN

Design, ports and capacity are in [../MEDIA.md](../MEDIA.md). Production specifics:

| Setting                                 | Value                                                                                                         |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `LIVEKIT_URL`                           | `http://<MEDIA_PRIVATE_IP>:7880`. The API calls LiveKit over the private network                              |
| `LIVEKIT_PUBLIC_URL`                    | `wss://rtc.DOMAIN`. Browsers connect here                                                                     |
| `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | The pair in `LIVEKIT_KEYS` in `deploy/env/livekit.env` on the media VPS. The secret is at least 32 characters |

- **Config:** rendered by `scripts/ops/render-livekit-config.sh` from `docker/livekit/livekit.production.yaml` and `caddy.production.yaml`. The script fills in the domain and the webhook key, and adds `prometheus_port: 6789`.
- **TURN:** LiveKit's embedded TURN runs with `external_tls: true`, `tls_port: 5349` and `udp_port: 3478`. Caddy terminates TLS for `turn.DOMAIN` on 443 and forwards plain TCP to 5349. Clients on networks that block UDP fall back to TURN over TLS on 443, which looks like HTTPS.
- **Webhooks:** LiveKit posts room and participant events to `https://api.DOMAIN/api/v1/webhooks/livekit`, signed with the API key. The API uses them for attendance. nginx does not rate-limit this path. If they fail, the `LiveKitWebhooksFailing` alert fires.
- **Ghost moderators:** staff observing a class get hidden, subscribe-only tokens (PRD §11). Nothing else needs configuring.
- **DNS:** `rtc.` and `turn.` must resolve straight to the media VPS, not through Cloudflare.

To check: open a class on staging from a mobile network, run the pre-join network check, and confirm that the relay path works.

## Identity: Keycloak

| Setting                                                    | Value                                                                                                     |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `KEYCLOAK_URL`                                             | `https://auth.DOMAIN`                                                                                     |
| `KEYCLOAK_REALM`                                           | `quranclass`                                                                                              |
| `KEYCLOAK_AUDIENCE`                                        | `quranclass-api`                                                                                          |
| `KEYCLOAK_PORTAL_CLIENT_ID`                                | `quranclass-portal`                                                                                       |
| `KEYCLOAK_ADMIN_CLIENT_ID`, `KEYCLOAK_ADMIN_CLIENT_SECRET` | `quranclass-backend` and its secret. A service account that manages users (role changes, account closure) |
| `STAFF_MFA_REQUIRED`, `STAFF_MFA_ACR_VALUES`               | Staff must sign in with OTP. Keep this on in production                                                   |
| `BOOTSTRAP_SUPER_ADMIN_EMAILS`                             | First super admin, granted on first sign-in. Empty it afterwards                                          |

The portal uses `KEYCLOAK_ISSUER`, `KEYCLOAK_CLIENT_ID` and `KEYCLOAK_CLIENT_SECRET` in `portal.env`.

- **Realm setup:**
  - The first realm is rendered by `scripts/ops/render-keycloak-realm.mjs` (deployment.md §7.3). It sets redirect URIs for `www.DOMAIN`, SMTP and the password policy.
  - Google sign-in is optional. Set its client ID and secret in `keycloak-realm.env`, or leave them empty to drop the provider.
- **Database:** Keycloak runs in production mode with its own `keycloak` database on the db VPS.
- **Proxy:** Keycloak sits behind nginx (`KC_PROXY_HEADERS=xforwarded`).
- **Admin console:** the master realm is blocked at nginx. Use the SSH tunnel in deployment.md §7.3.
- **Upgrades:** Keycloak migrates its database on start. Take a backup first, and upgrade on staging first.

## Errors: Sentry

See [observability.md](observability.md) §1. Create two projects (API and portal), and set the rate limits and data-scrubbing defaults in Sentry's project settings. Use `sentry.io` (data in the US or EU), or self-host if data residency requires it.

## Object storage (S3-compatible)

| Setting                                    | Value                                                                 |
| ------------------------------------------ | --------------------------------------------------------------------- |
| `S3_ENDPOINT`                              | The provider's endpoint, for example `https://eu2.contabostorage.com` |
| `S3_REGION`                                | Provider region                                                       |
| `S3_BUCKET`                                | Uploads bucket. Private: the API hands out short-lived signed URLs    |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | A key limited to this bucket                                          |
| `S3_FORCE_PATH_STYLE`                      | `true` for most S3-compatible providers                               |

The portal's Content-Security-Policy must allow the bucket's origin (`PUBLIC_STORAGE_ORIGIN` in `portal.env`; security-headers.md). Otherwise previews and downloads are blocked.

Set the bucket's CORS rules to allow `PUT` and `GET` from `https://www.DOMAIN` only, if the browser uploads directly. Backups and replication: backup-and-restore.md §3.

## Redis (shared rate limits)

Events and jobs run on PostgreSQL (ARCHITECTURE §13.1). Redis has one job: **API rate-limit counters**. With `REDIS_URL` set, every API container counts in Redis (`@nest-lab/throttler-storage-redis`, keys prefixed `throttle:`), so a client gets one limit however many containers run. Without it, each process counts in memory, which is right for one container, development and tests.

Before running more than one API container, add a `redis` service (`redis:8-alpine`, password set, private network only) to the app profile of `docker-compose.prod.yml` and set `REDIS_URL=redis://:PASSWORD@redis:6379` for the API. The admin Integrations page shows whether Redis answers. nginx and Cloudflare also rate-limit at the edge per IP.

## Web Push and WhatsApp

- **Web Push:** generate a VAPID key pair once (`npx web-push generate-vapid-keys`) and set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (a `mailto:` address the push services can contact). Users turn browser notifications on in Settings → Notifications; the portal serves the service worker at `/sw.js`. Push mirrors email: every message that would be emailed also goes to subscribed browsers. Subscriptions the push service reports gone are deleted at once; ones that fail 5 times in a row, or expire, are removed every 6 hours. iPhone and iPad receive web push only when the site is added to the home screen (iOS 16.4+).
- **WhatsApp:** messages a business starts must use a template Meta approved. Create one Twilio Content template per language with three variables, `{{1}}` title, `{{2}}` body and `{{3}}` link, get them approved, then set `WHATSAPP_PROVIDER=twilio`, `TWILIO_WHATSAPP_FROM=whatsapp:+92…` and `TWILIO_WHATSAPP_CONTENT_SID_EN` / `_UR` (they reuse the Twilio account above). WhatsApp mirrors SMS (time-critical messages) and is opt-in: a user receives it only after turning it on in Settings → Notifications, and only on a verified number.
- **Test sends:** admin → Integrations sends a test email, SMS, WhatsApp message or browser notification to the signed-in staff member's own contact details, never to anyone else.

# PRD alignment review

Status: 2026-12-06. Compares what is built so far with **Quran Learning & Ustad Marketplace, PRD v1.0** (development review 1). The PRD is the source of truth; where this repository or `ARCHITECTURE.md` disagrees with it, the PRD wins unless a decision below says otherwise.

## 1. Verdict

- **Technical foundation: aligned.** Stack, modular monolith, Keycloak, LiveKit, problem-details API, audit trail and money handling match PRD sections 24, 25, 27 and 28.
- **Product scope: partly aligned.** The PRD describes a *marketplace* (Ustads apply, propose fees, accept bookings, earn commission-based payouts) plus a full LMS. The first build modelled an *academy* (super admin creates teachers and sets prices). The data model must be extended before more features are built.
- **Four direct conflicts** existed between earlier verbal instructions and the PRD (section 4). They are resolved in favour of the PRD, following the product owner's instruction of 2026-12-06 to build according to it. The product owner can reverse any of them.

## 2. What already matches

| PRD | Built |
|---|---|
| §24 NestJS, Prisma, PostgreSQL, Keycloak, Redis/BullMQ, LiveKit, S3-compatible storage, OpenAPI | Same stack; OpenAPI generated from Zod schemas |
| §25 Modular monolith; media, auth and workers deployed separately | Module boundaries with facades; separate media VPS planned; worker process planned |
| §27 Versioned API, schemas, pagination, validation, errors, rate limits | `/api/v1`, keyset pagination, Zod validation, RFC 9457 errors, throttling |
| §27 Keycloak OIDC instead of own passwords | Keycloak only; API verifies tokens via JWKS |
| §3 Resource-level permissions enforced on the API | Global auth guard; database permissions; ownership checks in each use case |
| §8 Store UTC, display local, keep recurrence intent across DST | Recurring slots stored as weekday + minute + IANA timezone |
| §8 No double booking, DB-level protection, temporary holds | Advisory lock design, partial unique indexes, hold expiry |
| §9 Integer minor units, unique transaction IDs, duplicate detection | Money in minor units; unique transaction reference; screenshot checksum |
| §10 LiveKit, short-lived scoped tokens, a copied URL grants nothing | Token design per session room |
| §11 Moderator listen-only, audit join/leave | Hidden, subscribe-only token; `ModerationVisit` + audit row before token |
| §26 FKs, indexes, migrations, timestamps, statuses, no destructive edits | Same conventions; CHECK constraints and partial indexes in migration |
| §28 Private files, expiring signed URLs, audit logs | Private buckets + presigned URLs; `audit_logs` |

## 3. Gaps to close (P0 unless marked)

Status as of 2026-12-06, backend. **Closed** means built, unit-tested where there is domain logic, and covered by the product end-to-end run (109 checks against Keycloak, PostgreSQL, object storage, LiveKit webhooks and Mailpit: request → accept → agreement → pay → verify → class → attendance → assessment → earnings → payout, plus cancellation and refund, support, notifications, reviews, certificates, reports and staff). Portal screens are tracked in the portal repository.

| PRD | Requirement | Status |
|---|---|---|
| §3 | Staff roles and configurable permissions | **Closed.** Roles and permissions in the database, permission guard, staff MFA (`acr` or `amr`), staff invitation with Keycloak `staff` role sync, role and permission editor API |
| §5 | Registration: email verification, phone OTP, DOB, country, language, objective, level, terms; guardian details for minors; admin MFA | **Closed**, except Google sign-in (Keycloak identity provider, configuration only) and the guardian confirmation flow for self-registered minors (consent stays `PENDING`) |
| §6 | Ustad application: encrypted CNIC, documents, qualifications, statuses, interviews, weighted scoring, ranks, agreement | **Closed.** Rate proposals after approval: in progress |
| §7 | Marketplace filters; pause new bookings | **Closed.** Availability search per Ustad (`GET /teachers/:id/availability`) |
| §8 | Booking types; request, accept, pay, verify; versioned agreements; holidays; reschedule; replacement sessions; no double booking | **Closed.** Packages (hourly, monthly, trial, custom, revision), quotes with coupons, requests with expiry, payment holds, agreement acceptance by both parties, renewals, reschedule requests, holidays and leave. Double booking is blocked in the API and by exclusion constraints on `class_sessions`. Open: monthly weekly slots are reserved one period at a time; a reschedule does not check the Ustad's availability (the other party must accept it) |
| §9 | Payment statuses, verification, commission, earnings, withdrawals, payouts, ledger, coupons | **Closed.** Proof upload with duplicate detection, amount checks, double-entry ledger (append-only, balanced per journal by a deferred trigger), commission rules in basis points, earning release, withdrawals, payouts, refunds, trial balance. Open: payer statement endpoint; a payment verified after its hold expired needs a manual refund; PKR is assumed in places |
| §10 | Audio and video with audio-only fallback; device and network test; Quran/Qaida reader | **Backend closed:** LiveKit join tokens (10 minutes, room-bound), webhooks, quality samples. Client behaviour per ARCHITECTURE.md §5.7 is built in the portal. The reader shows lesson references only: no Quranic text is stored until a licensed source is chosen |
| §11 | Moderator reason, consent and disclosure, emergency end, live board | **Closed.** Observation needs a reason and creates a monitoring log before the hidden, subscribe-only token; notes, escalation, end, terminate. The live board polls (no WebSocket yet) |
| §12 | Attendance statuses, connection events, grace and late thresholds | **Closed.** Derived from LiveKit webhooks by the `classes.attendance` job; disputes resolved by staff |
| §13–15 | Curricula, lessons, assignments, Quran reference data, assessments, progress, certificates | **Closed.** 114 surahs and 30 juz (6,236 ayahs) as metadata; supervisor review; certificates with public verification |
| §19 | Email, SMS, push, WhatsApp; EN/UR templates; reminders 24h/30m/5m | **Partly closed.** In-app and email with 45 EN/UR templates, preferences, deduplicated delivery log, reminders. SMS port with a log adapter; push and WhatsApp senders open |
| §20 | Cancellation and refund workflow | **Closed.** Preview, approval, session cancellation, refund through the ledger |
| §21 | Reviews and quality score (P1) | **Closed** behind the `reviews` flag: eligibility after completed classes, moderation, rating on the profile |
| §22 | Support tickets with safeguarding escalation | **Closed.** Internal notes never reach requesters; safeguarding needs its own permission |
| §23 | English and Urdu RTL from launch | Backend templates in both languages. Urdu copy needs native review |
| §4 | CMS for pages, blogs, FAQs, testimonials, SEO | **Closed.** FAQs seeded; no testimonials are seeded (real ones only) |
| §18 | Admin dashboards and reports | **Closed.** Overview, finance, classes and teachers reports; audit log explorer |
| §28 | Consent records, security events, encrypted CNIC, malware scanning, tamper-resistant audit | **Closed**, except the ClamAV worker. `FILE_SCAN_MODE=skip` works in development only; production refuses to start without `clamav` |
| §40 | Do not hardcode commercial policies | **Closed.** Typed `SystemSettings`, `FeatureFlags`, admin API, audited changes |
| §37 | Dev, staging, production; www / app / admin / api / auth / rtc domains | Open |
| §29 | Stage 1: separate app, database and media servers | Planned in ARCHITECTURE.md §12; `worker.ts` entry point exists |

## 4. Conflicts and decisions

| # | Topic | Earlier instruction | PRD | Decision |
|---|---|---|---|---|
| 1 | Recording | Record every session; replay for all; keep forever | Disabled initially; consent-based recording is P2 (§10, §28, §40) | PRD: recording off at launch, behind the `classroom.recording` flag; consent, access and retention required before it is enabled |
| 2 | Moderator "ghost mode" | Join any class hidden, without approval | Authorized, non-disruptive listen-only; disclosed in advance with consent; no secret monitoring of children; reason logged (§11) | PRD: hidden, listen-only observation with advance disclosure, `CLASS_MONITORING` consent, a required reason per visit, audit and emergency end; live indicator is a setting |
| 3 | Teacher onboarding and pricing | Super admin creates and approves Qaris; fees set centrally | Ustads apply with documents, interview and ranking; teacher proposes fees, admin approves; commission (§6, §9, §40) | PRD: application, verification, interview, weighted score, rank, admin-approved rates, commission. Admin direct creation of teachers removed |
| 4 | Booking flow and trial | Pay → admin verifies; no trial | Request → Ustad accepts → pay → finance verifies; one free trial per student (§8, §40) | PRD: request, Ustad accepts, pay, finance verifies; one trial per student, switchable with `trial.enabled` |

## 5. Changes adopted from the PRD without further decision

- Terminology **Ustad** in product and API (`/v1/teachers`, `teacher-applications`), replacing "Qari".
- Urdu RTL at launch; next-intl in the portal; Inter for English and Noto Nastaliq Urdu for Urdu UI.
- Brand palette from §30 as the base (#174B36 primary, #C7A35B accent, #F7F8F5 background, #18221D text), executed to the Awwwards craft standard with restrained motion, light and dark mode.
- Group classes move to a later phase (§39 lists them as an additional feature).
- Nginx at the edge behind Cloudflare; Prometheus, Grafana and Sentry; GitHub Actions; Playwright and k6.
- Commercial values (commission, trial, grace, holds, refunds) live in `SystemSettings`, not code.

## 6. Impact on existing work

- **Schema:** extend to the §26 entity list; the current 11 module files are a subset. Nothing is deployed, so the init migration can be regenerated.
- **Qari module:** becomes `teachers` with an application pipeline and ranks.
- **Auth:** roles and permissions move to the database (§26 Roles, Permissions, UserRoles); Keycloak keeps authentication, email verification and staff MFA. See ARCHITECTURE.md section 2.
- **Portal:** rename Qari to Ustad, adopt the PRD palette, add Urdu.
- **Testing:** the PRD names Jest; the project uses Vitest, Nest 12's default with the same API. Keep Vitest unless Jest is required.

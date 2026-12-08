# Quran Class: System Architecture

Status: draft v2, 2026-12-06.

This document follows **PRD v1.0, "Quran Learning & Ustad Marketplace"**. The PRD is the source of truth. References such as §8 point to PRD sections. Gaps against the PRD and the decisions taken on conflicts are tracked in [PRD-ALIGNMENT.md](PRD-ALIGNMENT.md).

Scope: the backend (this repository), plus how the portal (`quranclass_portal`) and the infrastructure fit around it. The data model lives in [`prisma/schema/`](../prisma/schema). The portal's visual direction lives in `quranclass_portal/docs/DESIGN.md`.

## 1. Product

Quran Class is a Quran education marketplace, a learning management system and a live classroom in one product (§42). It replaces teaching over WhatsApp audio.

1. **Ustad application (§6).** An Ustad (teacher) applies with identity documents, qualifications and expected fees. Staff check the documents, interview the applicant and score the interview. The score sets a rank. An admin approves the rank and the rates. The Ustad accepts the teacher agreement, and the profile is published.
2. **Registration (§5).** A student or parent registers. The steps are: verify email, verify phone with a one-time code, complete the learner or child profile, choose a learning program.
3. **Marketplace (§7).** Students browse approved Ustads and filter them by specialization, language, gender, rank, rating, fee, days and time slots.
4. **Booking (§8).** The student picks a package and time slots, accepts a versioned agreement and sends a booking request. When the Ustad accepts, the slots are held while the student pays.
5. **Payment (§9).** The student pays by Easypaisa, JazzCash or bank transfer. They submit the transaction reference and a proof image. Finance checks that the money actually arrived, then the booking is confirmed and its sessions are generated.
6. **Live class (§10).** Ustad and student meet in a LiveKit room with audio and video. A Quran/Qaida reader shows the assigned lesson. Attendance is derived from connection events (§12).
7. **Assessment and progress (§14, §15).** After each class the Ustad submits a structured assessment. Progress is calculated from verified, unique curriculum ranges, not from the number of classes.
8. **Earnings (§9).** Each eligible completed class creates teacher earnings after a configurable commission. Ustads request withdrawals and admins record payouts.
9. **Moderation (§11).** Authorized moderators can observe any class in listen-only mode. Observation is disclosed in advance, consented to, and audited with a reason.

There are four interfaces (§2): the public website (`www`), the student/parent portal and the Ustad portal (`app`), and the admin portal (`admin`). English (LTR) and Urdu (RTL) are both available from launch (§23).

## 2. Roles and permissions

**Authentication is done by Keycloak:** registration, login, email verification, password reset, Google sign-in, session management and MFA. The backend has no passwords.

**Authorization is done by the application database**, using the PRD's Roles, Permissions and UserRoles entities (§26). The reasons:

- Super admins configure staff access in the admin portal (§3, §18).
- A change applies on the user's next request, without waiting for a token refresh.
- Every change is audited.

Keycloak token roles are not used for authorization.

### 2.1 Roles

| Role                  | Kind     | How it is granted                 | Access (§3)                                                                                |
| --------------------- | -------- | --------------------------------- | ------------------------------------------------------------------------------------------ |
| `student`             | customer | onboarding                        | Own profile, marketplace, bookings, classes, lessons, progress, payments, reviews, support |
| `parent`              | customer | onboarding                        | Linked children, their schedules, consent, progress, central payments                      |
| `ustad`               | customer | approval of a teacher application | Own profile, assigned students, requests, classes, assessments, availability, earnings     |
| `moderator`           | staff    | super admin                       | Live observation, quality reviews, complaints. No unrestricted finance or identity access  |
| `finance_manager`     | staff    | super admin                       | Payment verification, reconciliation, refunds, payouts                                     |
| `teacher_interviewer` | staff    | super admin                       | Application review, interviews, scoring                                                    |
| `support_agent`       | staff    | super admin                       | Support tickets and disputes                                                               |
| `academic_supervisor` | staff    | super admin                       | Curriculum, assessment review, private notes, certificate approval                         |
| `content_manager`     | staff    | super admin                       | CMS pages, blogs, FAQs, SEO                                                                |
| `super_admin`         | staff    | seeded, or another super admin    | Every permission                                                                           |

A user can hold several roles. Staff roles other than `super_admin` can be edited, and super admins can add custom staff roles.

### 2.2 Permissions

- **Permission keys are defined in code** (`src/common/auth/permissions.ts`), because code checks them. Which role holds which permission is data, edited in the admin portal.
- **Staff endpoints** declare `@RequirePermissions(...)`.
- **Customer endpoints** declare `@RequireRoles(...)`. Ownership (resource-level access, AC-24) is checked inside the use case, for example "this Ustad teaches this student".

Initial catalogue:

| Permission                                                        | Default holders                    |
| ----------------------------------------------------------------- | ---------------------------------- |
| `teacher_applications.review`                                     | teacher_interviewer                |
| `interviews.manage`                                               | teacher_interviewer                |
| `teachers.approve`                                                | super_admin (delegable, §3)        |
| `teachers.manage` (suspend, deactivate, rates)                    | super_admin                        |
| `teacher_documents.read`                                          | teacher_interviewer                |
| `students.read`                                                   | support_agent, academic_supervisor |
| `bookings.manage`                                                 | support_agent                      |
| `payments.verify`                                                 | finance_manager (delegable, §3)    |
| `refunds.manage`, `payouts.manage`, `ledger.read`                 | finance_manager                    |
| `classes.monitor`                                                 | moderator                          |
| `classes.terminate`                                               | moderator                          |
| `curriculum.manage`, `assessments.review`, `certificates.approve` | academic_supervisor                |
| `support.handle`                                                  | support_agent                      |
| `support.safeguarding`                                            | super_admin                        |
| `cms.manage`                                                      | content_manager                    |
| `staff.manage`, `settings.manage`, `audit.read`, `reports.read`   | super_admin                        |

### 2.3 Staff MFA

MFA is mandatory for admins (§28). When a user gains any staff role, the identity module also gives them the Keycloak realm role `staff`. The realm's browser flow requires OTP for that role. The API also refuses staff permissions when the token's `acr` claim shows no second factor.

### 2.4 Children

A child is a `User` without a Keycloak login. The child has a `StudentProfile` linked to one or more parents through `GuardianStudent`. A child cannot buy anything or accept financial agreements; a parent does that (§3). A parent may later give a child a login.

## 3. System overview

The Stage 1 layout (§29) puts the app, the database and the media server on separate machines.

```
                      ┌───────────────────── VPS "app" ─────────────────────┐
Browser ─► Cloudflare │ Nginx ─┬─► portal (Next.js: www / app / admin)        │
  │       (CDN, WAF)  │        ├─► api (NestJS, /api/v1, WebSockets)          │
  │                   │        └─► Keycloak (auth.)                           │
  │                   │ worker (same codebase) · Redis (BullMQ) · ClamAV      │
  │                   └────────┬───────────────────────────────┬──────────────┘
  │                            │ private network                │ server API + webhooks
  │                   ┌────────▼─────── VPS "db" ─┐   ┌─────────▼──── VPS "media" ─┐
  │                   │ PostgreSQL 18 + pgBackRest │   │ LiveKit server · coturn    │
  │                   └────────────┬──────────────┘   └─────────▲──────────────────┘
  │                                ▼                             │
  │               Contabo Object Storage (private)               │
  │               documents · payment proofs · backups           │
  └──── WebRTC (UDP / TCP / TURN-TLS 443), rtc. not proxied ─────┘
```

- **portal:** Next.js App Router. It serves the public site, the portals and the admin area, routed by host in production. It logs in through Keycloak and calls the API with the user's access token.
- **api:** stateless NestJS HTTP process. Several copies can run. It also serves the WebSocket gateway (§24) for live updates: request accepted, class started, monitoring board, notifications. The gateway uses a Redis adapter, so updates reach every copy.
- **worker:** same codebase, separate process. It runs queue consumers, schedules, outbox delivery, notifications, attendance derivation and malware scans. Slow work never runs in the API process.
- **Keycloak:** identity only (section 2).
- **LiveKit with coturn:** WebRTC media (§10). Its API secret exists only in the backend.

## 4. Backend: modular monolith

One deployable, split into modules with hard boundaries (§25). A module can later become a service without changing its callers.

### 4.1 Modules

| Module           | Owns (PRD §26 entities)                                                                                                                                                                                         | PRD          |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| `identity`       | Users, Roles, Permissions, RolePermissions, UserRoles, PhoneVerifications, ConsentRecords, SecurityEvents                                                                                                       | §3, §5, §28  |
| `students`       | StudentProfiles, GuardianProfiles, GuardianStudents                                                                                                                                                             | §5, §16      |
| `teachers`       | TeacherProfiles, Qualifications, TeacherDocuments, TeacherApplications, VerificationChecks, Interviews, InterviewAssessments, TeacherRanks, RateProposals, PayoutAccounts                                       | §6, §7, §17  |
| `scheduling`     | AvailabilityRules, Holidays, AvailabilityExceptions                                                                                                                                                             | §8           |
| `catalog`        | Courses, Packages, PricingRules                                                                                                                                                                                 | §8           |
| `booking`        | BookingRequests, Bookings, BookingPeriods (subscriptions), AgreementTemplates, Agreements, AgreementAcceptances, CancellationRequests                                                                           | §8, §20      |
| `classes`        | ClassSessions, ClassParticipants, MediaRooms, ConnectionEvents, AttendanceEvents, MonitoringLogs                                                                                                                | §10–§12      |
| `learning`       | Curricula, Lessons, LessonAssignments, Surahs, Ayahs, Juz, MushafEditions, Assessments, MistakeRecords, TeacherNotes, StudentProgress, MemorizationRecords, RevisionRecords, Certificates, CertificateApprovals | §13–§15      |
| `finance`        | Invoices, Payments, PaymentProofs, LedgerEntries, Coupons, CommissionRules, TeacherEarnings, Payouts, RefundRequests, RefundTransactions                                                                        | §9, §20      |
| `reviews` (P1)   | Reviews, Ratings, ModerationRecords                                                                                                                                                                             | §21          |
| `notifications`  | Notifications, NotificationTemplates, DeliveryLogs, NotificationPreferences                                                                                                                                     | §19          |
| `support`        | Tickets, TicketMessages, Attachments                                                                                                                                                                            | §22          |
| `cms`            | Pages, Blogs, FAQs, Testimonials, SEOSettings                                                                                                                                                                   | §4           |
| `platform`       | SystemSettings, FeatureFlags, AuditLogs, FileObjects, IdempotencyKeys, WebhookReceipts                                                                                                                          | §26–§28, §40 |
| `reporting` (P1) | read-only views over the other modules                                                                                                                                                                          | §31          |

### 4.2 Module rules

1. A module reads and writes only its own tables. Foreign keys across modules exist for integrity, but a module never queries or `include`s another module's models.
2. A module exposes a facade and its contract types through `index.ts` and `<module>.contracts.ts`. Other modules import only those. A dependency-cruiser rule in CI fails the build on any other cross-module import.
3. **Facade calls** are used when the caller needs an answer now, for example `teachers.assertBookable(teacherId)`.
4. **Events** are used when something happened and others may react, for example `payment.verified`. The emitter does not know who listens.
5. The domain layer is plain TypeScript: no NestJS, Prisma or HTTP imports. State machines, scoring and pricing rules live there and are unit tested.
6. Columns that only record who acted (`reviewedById`, `approvedById`, `actorId`) are plain UUIDs, not foreign keys. Audit rows stay valid, and `User` does not become a model that everything depends on.

### 4.3 Folder layout

```
src/
  main.ts                    HTTP entry point
  worker.ts                  worker entry point
  app.module.ts / worker.module.ts
  config/                    environment schema (zod); the process refuses to start on bad config
  common/                    auth guard and decorators, permissions, errors, problem details, pagination
  infrastructure/            prisma, redis, queue, livekit, s3, crypto (field encryption)
  modules/<module>/
    <module>.module.ts
    index.ts                 public surface: facade and contract types only
    <module>.facade.ts
    <module>.contracts.ts    zod schemas and types shared with other modules and the API
    api/                     controllers
    application/             use cases, queries, event handlers, ports
    domain/                  state machines, policies, calculations
    infrastructure/          Prisma repositories, external adapters (Keycloak, SMS, LiveKit)
  generated/prisma/          Prisma client output (not committed)
```

### 4.4 Events and the outbox

A use case writes its changes and its events in one database transaction, using `@nestjs/outbox` with the PostgreSQL store. The store keeps its own `nest_outbox` schema. The worker delivers events to handlers. Handlers are idempotent and keyed by event ID. If the process crashes after the commit, the event is still delivered.

| Event                                                              | From     | Handled by                                          |
| ------------------------------------------------------------------ | -------- | --------------------------------------------------- |
| `teacher_application.submitted`                                    | teachers | notifications (staff)                               |
| `interview.scheduled`, `teacher.approved`                          | teachers | notifications                                       |
| `booking_request.created` / `.accepted` / `.declined` / `.expired` | booking  | notifications, scheduling                           |
| `payment.submitted`                                                | finance  | notifications (finance)                             |
| `payment.verified`                                                 | finance  | booking (confirm, generate sessions), notifications |
| `payment.rejected`                                                 | finance  | notifications                                       |
| `session.completed`                                                | classes  | finance (earnings), learning (prompt assessment)    |
| `session.missed` (`*_NO_SHOW`, `BOTH_ABSENT`)                      | classes  | notifications, booking (replacement or credit)      |
| `assessment.submitted`                                             | learning | notifications, learning (progress)                  |
| `cancellation.approved`                                            | booking  | finance (refund), classes (cancel future sessions)  |
| `payout.paid`                                                      | finance  | notifications                                       |

### 4.5 API

- REST under **`/api/v1`**, documented with OpenAPI generated from the Zod schemas. Health checks stay outside the prefix, at `/health/live` and `/health/ready`.
- Errors are RFC 9457 problem details. The `code` field is stable, and the portal translates it into English or Urdu.
- Lists use keyset pagination on UUID v7 IDs.
- `POST` endpoints that create bookings, payments or withdrawals require an `Idempotency-Key` header (§27).
- Rate limits are per route. They are stricter on OTP, uploads and anything that creates records.

The PRD's endpoint list (§27), and where each endpoint lives:

| Endpoint                                                                                    | Module             |
| ------------------------------------------------------------------------------------------- | ------------------ |
| `GET /api/v1/teachers`, `GET /api/v1/teachers/:id`                                          | teachers           |
| `POST /api/v1/teacher-applications` (plus `PATCH /:id`, `POST /:id/submit`, `GET /me`)      | teachers           |
| `POST /api/v1/admin/interviews`, `POST /api/v1/admin/interviews/:id/assessment`             | teachers           |
| `POST /api/v1/admin/teachers/:id/approve`                                                   | teachers           |
| `GET /api/v1/teachers/:id/availability`                                                     | scheduling         |
| `POST /api/v1/bookings`, `POST /api/v1/bookings/:id/accept`                                 | booking            |
| `POST /api/v1/bookings/:id/cancel-request`                                                  | booking            |
| `POST /api/v1/payments/proof`, `POST /api/v1/admin/payments/:id/verify`                     | finance            |
| `POST /api/v1/withdrawals`                                                                  | finance            |
| `GET /api/v1/classes/upcoming`, `POST /api/v1/classes/:id/join-token`                       | classes            |
| `POST /api/v1/classes/:id/assessment`, `GET /api/v1/students/:id/progress`                  | learning           |
| `POST /api/v1/support/tickets`                                                              | support            |
| `GET /api/v1/admin/reports`                                                                 | reporting          |
| `GET /api/v1/me`, `POST /api/v1/me/onboarding`, `/api/v1/me/phone/*`, `/api/v1/me/children` | identity, students |

## 5. Core flows

### 5.1 Registration and onboarding (§5)

1. The user signs up in Keycloak with full name, email and password, or with Google. Keycloak verifies the email before the first login completes.
2. On the first API call, the identity module creates the `User` row from the token (`sub`, email, name).
3. In onboarding, the user chooses **"I am learning"**, **"I am a parent"** or **"Become an Ustad"**. The user then gives date of birth, country, city (optional), preferred language, time zone (detected, editable), and accepts the terms and privacy policy. Each acceptance is stored as a `ConsentRecord` with the document version.
4. **Phone verification:** `POST /me/phone/verification` sends a 6-digit code through the SMS port. The code is stored hashed, lives 10 minutes, allows 5 attempts, and can be resent after 60 seconds. `POST /me/phone/verification/confirm` marks the phone verified.
5. **Learner:** gives learning objective and current level. If the learner is younger than `students.adultAge`, they must also give guardian details and guardian consent. Then they choose a program and land on the dashboard.
6. **Parent:** adds children (name, date of birth, gender, objective, level), each with consent to class monitoring and data handling. Each child has its own Ustads, schedule, attendance and progress (§5).
7. **Ustad applicant:** continues to the teacher application (5.2).

The roles `student` and `parent` are granted in the database during onboarding. `ustad` and all staff roles are never self-selected.

### 5.2 Ustad application and approval (§6)

**Application data:** personal details, photo, CNIC number with front and back images, institute, qualifications and certificates (Hafiz, Qari, Alim, Tajweed, Ijazah where applicable), experience, specializations (Qaida, Nazra, Tajweed, Hifz, revision), languages, age groups, availability and time zone, expected hourly and monthly fees, biography, optional introduction video, payout details (bank, JazzCash or Easypaisa), references, and acceptance of the teacher agreement and code of conduct. Identity and financial data are never public.

**Application statuses:**

| From                          | Action                                                   | To                    | Who                           |
| ----------------------------- | -------------------------------------------------------- | --------------------- | ----------------------------- |
| —                             | start                                                    | `DRAFT`               | applicant                     |
| `DRAFT`, `DOCUMENTS_REQUIRED` | submit (complete data and documents, agreement accepted) | `SUBMITTED`           | applicant                     |
| `SUBMITTED`                   | start review                                             | `UNDER_REVIEW`        | `teacher_applications.review` |
| `UNDER_REVIEW`                | request documents (reason)                               | `DOCUMENTS_REQUIRED`  | `teacher_applications.review` |
| `UNDER_REVIEW`                | schedule interview (interviewer, time, invitation)       | `INTERVIEW_SCHEDULED` | `interviews.manage`           |
| `INTERVIEW_SCHEDULED`         | cancel interview                                         | `UNDER_REVIEW`        | `interviews.manage`           |
| `INTERVIEW_SCHEDULED`         | submit assessment                                        | `INTERVIEW_COMPLETED` | the interviewer               |
| `INTERVIEW_COMPLETED`         | approve with rank and rates                              | `APPROVED`            | `teachers.approve`            |
| any open status               | reject (reason)                                          | `REJECTED`            | `teacher_applications.review` |

A rejected applicant can apply again after `teachers.reapplicationDays`.

**Verification checks:** identity, documents, qualifications, references and safeguarding. Each check is recorded with its result, notes and checker.

**Interview scoring:** the interviewer scores each criterion from 0 to 100. The weighted score is `Σ score × weight / 100`. The weights and thresholds are settings, copied onto each assessment when it is submitted.

| Criterion                     | Weight |     | Score    | Rank          |
| ----------------------------- | ------ | --- | -------- | ------------- |
| Quran recitation              | 25     |     | below 60 | not qualified |
| Tajweed knowledge             | 25     |     | 60–74    | Certified     |
| Teaching methodology          | 20     |     | 75–89    | Advanced      |
| Communication                 | 10     |     | 90–100   | Expert        |
| Experience and qualifications | 10     |     |          |               |
| Professionalism               | 5      |     |          |               |
| Technical readiness           | 5      |     |          |               |

Approval is blocked when any of these is true, whatever the score: a critical qualification failure, a failed safeguarding check, or a rank of "not qualified". The internal rank is kept separate from public reviews.

**After approval:**

1. The `TeacherProfile` becomes `PENDING_AGREEMENT`. The user gains the `ustad` role.
2. The Ustad accepts the teacher agreement. The profile becomes `ACTIVE` and is published.
3. Later states are `SUSPENDED` and `DEACTIVATED`. Both take effect at once (`teacher.status_changed`):
   - Join tokens are refused (`class-teacher-unavailable`) and the profile leaves the catalog.
   - Open rooms close; their sessions go to `UNDER_REVIEW`.
   - `TENTATIVE` and `SCHEDULED` sessions that have not ended are cancelled with the reason `Ustad unavailable`.
   - Pending booking requests are declined.
   - Families get one notice per booking (`teacher.classes_withdrawn`), never the reason. The per-session cancellation notices are suppressed.
   - Staff get one internal ticket listing the bookings, for replacements, credits or refunds: `BOOKING`/`HIGH`, or `CHILD_SAFETY`/`URGENT` for a safeguarding suspension (`POST /admin/teachers/:id/safeguarding-suspend`, open to `support.safeguarding`). A safeguarding suspension does not tell the Ustad the reason.
   - Reinstating restores the profile and bookings; cancelled classes are not restored.
4. The Ustad can pause new bookings without affecting confirmed classes (§7).
5. Changes to verified qualifications, identity or approved rates go through approval. Rates use `RateProposal`: the teacher proposes, an admin approves (§17, §40). Display name, teaching details, qualifications and certificates, photo, introduction video and identity documents use `TeacherChangeRequest`. The Ustad sends one with `POST /me/teacher-profile/change-requests`. Staff with `teachers.approve` approve it at `/admin/teacher-change-requests`; each file opening is audited.
6. Rank follows ongoing quality review. `POST /admin/teachers/:id/rank` writes a `QUALITY_REVIEW` or `ADMIN_OVERRIDE` rank record. `GET /admin/teachers/:id/quality` (reporting module) gathers the review inputs: attendance, no-shows, punctuality, reviews, overdue assessments, connection quality, complaints and the interview score.
7. An Ustad sees the progress of current learners, and of former learners for `teachers.formerStudentAccessDays` (default 30) after the last class (PRD §17 UST-02, AC-24). Only an `ACTIVE` Ustad has this access.

### 5.3 Marketplace (§7)

`GET /api/v1/teachers` lists only `ACTIVE` profiles (AC-05). Filters: name, specialization, language, gender, experience, rank, rating, hourly or monthly fee range, days, time slots and trial availability. The public profile shows photo, verified badge, biography, qualifications, experience, specialties, languages, rating and review count, completed classes, active students, rates and availability.

### 5.4 Booking (§8)

**Types:** hourly session, monthly recurring package (a fixed number of sessions per period), free or paid trial (one per eligible student), custom package and revision session.

1. **Request.** The student, or a parent for a child, picks course and level, package, weekly pattern (weekday plus start time in an explicit IANA time zone) and start date. They review the price and the agreement preview. `POST /bookings` creates a `BookingRequest` (`PENDING`) with a price snapshot. It expires after `booking.requestTtlHours`.
2. **Accept.** The Ustad accepts (or declines with a reason). In one transaction:
   - the `Booking` (`AWAITING_PAYMENT`) and its `Agreement` are created, the Agreement being a snapshot of parties, course, fees, duration, days and times, validity, payment, cancellation and missed-class terms, with its template version;
   - the first period's `ClassSession` rows are created as `TENTATIVE`, with a hold that expires after `booking.paymentHoldHours`;
   - the `Invoice` is created as `UNPAID`.
3. **Agreement.** Both parties accept the agreement digitally. Each acceptance stores user, version, timestamp and IP address (AC-11).
4. **Payment.** See 5.5. On `payment.verified` the booking becomes `CONFIRMED` and the tentative sessions become `SCHEDULED`.
5. **Expiry.** If the hold expires unpaid, the sessions are `CANCELLED` and the booking is `EXPIRED`.

**Booking statuses:** `AWAITING_PAYMENT`, `CONFIRMED`, `PAST_DUE`, `COMPLETED`, `CANCELLED`, `EXPIRED`.

**No double booking (AC-10).** PostgreSQL enforces it with exclusion constraints on `class_sessions` (`btree_gist`):

```sql
EXCLUDE USING gist (teacher_id WITH =, tstzrange(starts_at, ends_at) WITH &&)
  WHERE (status NOT IN ('CANCELLED', 'RESCHEDULED'));
EXCLUDE USING gist (student_id WITH =, tstzrange(starts_at, ends_at) WITH &&)
  WHERE (status NOT IN ('CANCELLED', 'RESCHEDULED'));
```

Tentative sessions take part in these constraints, so two students cannot hold the same slot. A conflicting accept fails with `409 slot-unavailable`.

**Calendar.**

- Sessions are generated per period from the weekly pattern in its time zone, then stored in UTC. Wall-clock intent survives daylight-saving changes.
- Dates blocked by the Ustad (holidays, breaks, exceptions) are skipped and do not count toward the period.
- A single session, or all future sessions, can be rescheduled; replacement sessions are linked to the session they replace.
- Monthly periods renew. A renewal invoice is created when `booking.renewalNoticeSessions` sessions remain.

### 5.5 Payment verification (§9)

1. The payer sees the platform's account instructions for the chosen method.
2. They upload the proof straight to object storage through a presigned URL. They then call `POST /payments/proof` with method, transaction reference, amount, paid-at time and the file ID. This creates a `Payment` (`PENDING_VERIFICATION`) and moves the invoice to `PENDING_VERIFICATION`.
3. Duplicate detection: a unique index on (method, transaction reference) for payments that were not rejected, and a warning when the proof file's SHA-256 matches an earlier proof.
4. **Finance verifies that the funds were received**, not just that a screenshot exists. Verification records the amount received and the statement or account reference (§9, page 24).
5. Approve: invoice `PAID`, ledger entries posted, `payment.verified` emitted. Reject: reason recorded, invoice back to `UNPAID`, and the payer may submit again.

**Invoice statuses:** `UNPAID`, `PENDING_VERIFICATION`, `PAID`, `OVERDUE`, `PARTIALLY_REFUNDED`, `REFUNDED`, `DISPUTED`, `VOID`. **Payment statuses:** `PENDING_VERIFICATION`, `APPROVED`, `REJECTED`.

Phase 2 adds merchant APIs. They create the same `Payment` rows, confirmed by a provider callback instead of a person.

### 5.6 Ledger, commission, earnings and payouts (§9)

The ledger is double-entry and append-only. Each journal's entries sum to zero. A correction is a reversing journal, never an edit.

| Event                      | Debit                              | Credit                                                                           |
| -------------------------- | ---------------------------------- | -------------------------------------------------------------------------------- |
| Payment verified           | `platform_cash`                    | `deferred_revenue`                                                               |
| Eligible session completed | `deferred_revenue` (session share) | `teacher_payable:<id>` (share minus commission), `platform_revenue` (commission) |
| Refund paid                | `deferred_revenue`                 | `platform_cash`                                                                  |
| Payout paid                | `teacher_payable:<id>`             | `platform_cash`                                                                  |

**Commission.** The rate comes from `CommissionRules`. The most specific active rule wins: teacher plus package, then teacher, then rank, then package, then global. The global default is 20% and is a setting. The rate used is copied onto each earning.

**Earnings and payouts.** A new earning is `PENDING`. After `finance.settlementHoldDays` without a dispute it becomes `AVAILABLE`. The Ustad requests a withdrawal from the available balance. The payout moves `REQUESTED` → `APPROVED` → `PAID` (with proof and reference), or to `REJECTED`. The settlement cycle is weekly or monthly, a setting.

**Coupons** reduce the invoice amount, and the discount is recorded in the ledger. Statements and reconciliation reports are generated from the ledger.

### 5.7 Live class (§10)

1. `POST /classes/:id/join-token` works only for the session's own Ustad and student (or the student's parent), from `classes.earlyJoinMinutes` before the start until the scheduled end.
2. The token lives 10 minutes and is bound to the room `session-<id>`. It allows microphone and camera. Audio-only fallback, adaptive video and reconnection run on the client (AC-17).
3. A pre-join check tests microphone, camera and network.
4. The room shows the assigned lesson (Juz, Surah, Ayah range, Mushaf page) in the Quran/Qaida reader to both participants.
5. LiveKit webhooks (`participant_joined`, `participant_left`, `room_finished`) arrive at `/api/v1/webhooks/livekit`. The API verifies the signature, drops repeats using `webhook_receipts`, stores the `ConnectionEvent` and queues attendance work.
6. **Recording is off.** It is behind the `classroom.recording` feature flag, and turning it on requires consent, access rules and a retention policy (§10 P2, §28, §40).

**Quality bar: smoother than Zoom or Google Meet** (product owner, 2026-12-06). The classroom is built for one job, a Quran lesson over Pakistani mobile and home networks, and must beat general meeting tools at it.

| Area             | Design                                                                                                                                                                                                                                                                                                                   | Target                                                          |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| Joining          | No install and no lobby form. One tap from the dashboard's "Join" button. The token is fetched and `room.prepareConnection()` runs as the class page loads. The device check is remembered per device.                                                                                                                   | Join P95 ≤ 3 s (PRD limit 10 s)                                 |
| Recitation audio | **Recitation mode**, on by default for the reciting party. Opus at 48–64 kbps mono with forward error correction and RED (redundant packets). DTX is off, so soft letters and long madd are not cut. Browser noise suppression and auto gain are switchable; general meeting tools distort melodic recitation with them. | No audible clipping of madd or ghunnah in a 5% packet-loss test |
| Bad networks     | TURN over TLS on 443 and ICE over TCP for mobile networks that block UDP. Simulcast, dynacast and adaptive stream. Audio has priority over video. Below a quality threshold, video steps down and then drops to audio-only automatically, with a visible notice.                                                         | Usable audio at 3G profile (400 kbps, 300 ms RTT, 5% loss)      |
| Reconnect        | LiveKit session resume and ICE restart. The UI shows "reconnecting" in place, with no page reload and no rejoin step. Attendance counts it as an interruption, never as absence (5.8).                                                                                                                                   | Recovery ≤ 5 s after a 10 s network drop                        |
| Latency          | The media server sits in the Contabo region with the lowest measured round trip from major Pakistani ISPs (measure Mumbai, Singapore and EU before choosing).                                                                                                                                                            | Mouth-to-ear ≤ 250 ms within Pakistan                           |
| Device           | Works in mobile browsers and as an installable PWA. Screen wake lock during class. Bluetooth headset routing. Survives tab switching.                                                                                                                                                                                    | Chrome, Safari, Firefox, Edge current versions (§29)            |
| Focus            | The Quran/Qaida reader with the assigned range is the main area, not a grid of faces. Controls are large and simple for children and elderly learners.                                                                                                                                                                   | —                                                               |
| Measurement      | The client reports packet loss, jitter, round trip time and bitrate every 10 s during class. Samples are stored as quality metrics and shown in Grafana. Every release is tested with network emulation (`tc netem`, Chrome throttling) and a LiveKit load test before deploy.                                           | 100 concurrent one-to-one rooms (§29)                           |

### 5.8 Attendance (§12)

Session statuses: `TENTATIVE`, `SCHEDULED`, `WAITING_FOR_USTAD`, `WAITING_FOR_STUDENT`, `IN_PROGRESS`, `COMPLETED`, `STUDENT_NO_SHOW`, `USTAD_NO_SHOW`, `BOTH_ABSENT`, `INTERRUPTED`, `RESCHEDULED`, `CANCELLED`, `UNDER_REVIEW`.

- Connection events give each participant's connected intervals. The overlap is the intersection of the Ustad's and the student's intervals (AC-18).
- At start plus `attendance.graceMinutes` (default 10), a missing party gives `USTAD_NO_SHOW`, `STUDENT_NO_SHOW` or `BOTH_ABSENT`.
- Lateness beyond `attendance.lateThresholdMinutes` is recorded.
- At the end, overlap of at least `attendance.minEligiblePercent` of the scheduled duration gives `COMPLETED`.
- Disconnects followed by reconnects are recorded as interruptions, never as absence. A session that falls short because of interruptions becomes `INTERRUPTED`.
- An early end records its duration and reason.
- `BOTH_ABSENT` and disputed sessions become `UNDER_REVIEW`.
- What each status means financially (earning, credit or replacement) follows the accepted agreement and the settings.

### 5.9 Moderation (§11)

1. The live board lists active, waiting and missed classes with participants, duration and status. It updates over WebSockets.
2. `POST /api/v1/admin/classes/:id/observe` requires `classes.monitor` and a **reason**. In one transaction the API writes a `MonitoringLog` (moderator, room, reason) and an audit row. Only then does it issue the token.
3. The token is listen-only and non-disruptive: `hidden: true`, `canSubscribe: true`, `canPublish: false`, `canPublishData: false`. The leave time comes from the webhook.
4. The moderator can add internal notes, report conduct, escalate (this opens a safeguarding ticket) and, with `classes.terminate`, end the class in an emergency.
5. **Disclosure and consent.** At registration, students and parents (for children) accept a `CLASS_MONITORING` consent. The teacher agreement includes it for Ustads. The classroom shows a permanent notice that classes may be observed for safety and quality. Whether a live "observer present" indicator also appears is the setting `moderation.showObserverPresence`.
6. Moderators cannot download media.

### 5.10 Lessons, assessment, progress and certificates (§13–§15)

- **Reference data.** Surah metadata (114 Surahs, ayah counts, Juz starts) ships in code with no Quranic text. Mushaf text (`MushafEdition`, `MushafPage`, `AyahText`) is never typed by hand and is not seeded: `scripts/quran/import-mushaf.ts` validates a dataset from a licensed source against the Hafs count and writes SQL for an `IMPORTED` edition. Learners see an edition only after an academic supervisor verifies it (`POST /admin/mushaf-editions/:id/verify`); until then the reader shows that the text is not yet licensed. Curricula and Qaida lessons are published only after academic supervisor review.
- **Lesson types.** Qaida lessons record the Qaida lesson and page and are tracked as skills (`SkillRecord`), never as Quran reading progress. Tajweed lessons record a syllabus topic. Only passed Sabaq, Sabqi and Manzil lessons need a completed ayah range.
- **Revision schedule.** `RevisionTrack` rows per Juz or Surah and cycle (Sabqi, Manzil, Dohrai) hold an interval and the next due date. A passed revision assessment that touches a track moves its due date forward. The Ustad sees overdue and due-today revision across their learners (`GET /me/revision-due`).
- **Placement.** An initial placement (`PlacementAssessment`) records level, starting point and a recommended curriculum, and updates the learner's objective and level.
- **Lesson assignment.** Program, lesson type (Sabaq, Sabqi, Manzil, Qaida lesson, revision), Juz, Surah, start and end Ayah, page, previous revision, instructions and date. The assignment shows in the classroom for both participants.
- **Assessment** (`POST /classes/:id/assessment`). Counters for recitation mistakes, hesitations, Tajweed mistakes and teacher prompts. Ratings for fluency, pronunciation, memorization accuracy and preparation. Also: completed range, specific Ayah mistakes (`MistakeRecord`), homework, next lesson, notes, and private supervisor notes. The result is one of: passed, repeat partially, repeat complete lesson, additional assessment required.
  - An assessment can be saved as a draft before it is submitted. After submission, corrections create audited revisions: the Ustad within `learning.assessmentCorrectionDays` (default 14), academic supervisors at any time. Students cannot edit.
- **Progress.** A submitted assessment with a passed range creates `MemorizationRecord` or `RevisionRecord` rows. Progress counts unique Ayah ranges, so overlapping ranges are merged, and keeps memorization separate from revision (AC-23). History stays when the student switches Ustad.
- **Progress insights.** Attendance rate and streak (Ustad no-shows never count against the learner), a weekly mistake trend, repeated-mistake Ayahs, Qaida and Tajweed skills and milestones come with `GET /students/:id/progress`; the dashboard overview (today's and next lesson, revision due, latest milestone) is `GET /students/:id/overview`.
- **Hifz exams.** `HifzExam` (per Juz or complete) is scheduled by staff with an examiner who holds `assessments.review`; the examiner records a result per Juz, and the exam passes only when every Juz passes. A coverage snapshot is stored with the result.
- **Certificates.** Each has a unique number and a QR verification link. Hifz certificates need a linked passed `HifzExam`, an academic assessment and a `CertificateApproval`; they are never issued automatically (AC-38).
- **Announcements.** Staff with `cms.manage` publish dashboard announcements in English and Urdu by audience (everyone, learners, parents, Ustads) and window (`/admin/announcements`); users read theirs at `GET /me/announcements`.

### 5.11 Cancellation and refunds (§20)

Request (reason category and details) → admin reviews agreement and payments → the system calculates refund, credit or replacement from the agreement and settings → approve or reject → future sessions cancelled → refund transaction and ledger entries → notifications. Nothing is terminated silently. A safeguarding emergency allows immediate contact suspension pending investigation.

### 5.12 Notifications (§19)

- Events map to templates by key, channel and locale (English or Urdu).
- Channels: in-app, email, SMS, browser push, and WhatsApp (approved templates and opt-in only).
- Every delivery is a queued job with retries and a deduplication key, and is recorded in `DeliveryLogs`.
- Users set preferences per channel.
- Class reminders are scheduled at `notifications.reminderOffsetsMinutes` (24 h, 30 min, 5 min). Each reminder checks again when it fires that the session is still scheduled.

### 5.13 Support (§22)

Ticket categories: payment, booking, teacher complaint, student complaint, technical, verification, refund, child safety, general. Each ticket has a unique number, priority, assignee, status, attachments and a conversation. Internal notes are kept apart from replies. Child-safety tickets are visible only to `support.safeguarding`. Both classroom participants have a report button.

## 6. Configuration (§40)

Commercial and policy values are settings, never code. Each setting key has a Zod schema and a default in code. A changed value is stored in `system_settings` with an audit row. Feature flags work the same way.

| Setting                                                                                       | Default (PRD proposed)                                      |
| --------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `finance.commissionBasisPoints`                                                               | 2000 (20%, stored in basis points so no floats touch money) |
| `finance.settlementCycle`, `finance.settlementHoldDays`                                       | weekly, 7                                                   |
| `trial.enabled`, `trial.durationMinutes`, `trial.perStudent`, `trial.priceMinor`              | true, 20, 1, 0                                              |
| `booking.allowedDurations`                                                                    | 30, 60                                                      |
| `booking.requestTtlHours`, `booking.paymentHoldHours`                                         | 24, 48                                                      |
| `booking.renewalNoticeSessions`                                                               | 3                                                           |
| `cancellation.noticeHours`                                                                    | 24                                                          |
| `classes.earlyJoinMinutes`                                                                    | 10                                                          |
| `attendance.graceMinutes`, `attendance.lateThresholdMinutes`, `attendance.minEligiblePercent` | 10, 5, 80                                                   |
| `teachers.interviewWeights`, `teachers.rankThresholds`                                        | as in 5.2                                                   |
| `teachers.reapplicationDays`                                                                  | 90                                                          |
| `students.adultAge`                                                                           | 18                                                          |
| `notifications.reminderOffsetsMinutes`                                                        | 1440, 30, 5                                                 |
| `moderation.showObserverPresence`                                                             | false                                                       |

| Feature flag          | Default |
| --------------------- | ------- |
| `classroom.recording` | off     |
| `payments.gateways`   | off     |
| `reviews` (P1)        | off     |

## 7. Data model conventions

- One Prisma file per module in `prisma/schema/`. Prisma 7.10.1 is pinned (npm's `latest` tag points at an 8.0 release candidate). The client is generated to `src/generated/prisma` and uses the `pg` driver adapter.
- Tables and columns are snake_case. The Prisma API is camelCase.
- IDs are UUID v7: time-ordered and safe to expose.
- Money is integer minor units plus an ISO 4217 currency code (PKR first). No floats.
- Instants are `timestamptz`. Recurring times are weekday plus minute-of-day in an explicit IANA time zone.
- Status columns hold state. Financial and audit rows are never updated destructively or deleted (§26).
- Rules Prisma cannot express are added as raw SQL in migrations: CHECK constraints, partial unique indexes, exclusion constraints, and append-only triggers on `audit_logs` and `ledger_entries`.

## 8. Access rules

Checked in the application layer. A role or permission alone is never enough: ownership is checked as well.

| Resource                           | student     | parent            | ustad                  | staff                                                   |
| ---------------------------------- | ----------- | ----------------- | ---------------------- | ------------------------------------------------------- |
| Teacher catalog                    | read        | read              | read                   | read; `teachers.manage`                                 |
| Teacher applications and documents | —           | —                 | own application        | `teacher_applications.review`, `teacher_documents.read` |
| Bookings and agreements            | own         | children's        | own students'          | `bookings.manage`                                       |
| Invoices, payments, proofs         | own         | children's        | —                      | `payments.verify`                                       |
| Join a class                       | own session | child's session   | own session            | observe with `classes.monitor`                          |
| Assessments                        | own (read)  | children's (read) | write for own sessions | `assessments.review`                                    |
| Private supervisor notes           | —           | —                 | —                      | `assessments.review`                                    |
| Earnings and payouts               | —           | —                 | own                    | `payouts.manage`                                        |
| Student contact details            | own         | children's        | none (§28)             | `students.read`                                         |

## 9. Security (§28)

- Access tokens are verified against Keycloak's JWKS: signature (RS256), issuer, audience `quranclass-api`, `typ`, expiry.
- Keycloak:
  - email verification required;
  - brute-force protection on (10 failures, waits from 1 to 15 minutes);
  - password policy: 10 to 128 characters, not the email, not one of the last 3;
  - 5-minute access tokens, 30-minute idle and 10-hour maximum sessions, 15-minute reset links;
  - refresh-token rotation is kept off (see the decision below);
  - sign-in error events kept 30 days and copied into security events;
  - English and Urdu (RTL) login and email theme;
  - MFA required for staff;
  - admin console reachable only from allowed IP addresses.
- **Refresh-token rotation: kept off (decision).** The portal refreshes the access token in more than one place: in server components (`getAuth`) and again in the NextAuth `jwt` callback through `SessionKeeper`, and parallel React Server Component requests can each refresh at once. With rotation on, the first refresh would invalidate the token the others hold, and users would be signed out at random. Refresh tokens live only in the portal's encrypted, httpOnly session cookie and never reach browser scripts, which limits what a stolen token exposes. Revisit if the portal moves to a single refresh point in its proxy.
- **Field encryption.** CNIC numbers and payout account numbers are encrypted with AES-256-GCM using versioned keys from the environment. An HMAC blind index on the CNIC detects duplicate applicants.
- **Files.**
  - Buckets are private. Uploads use presigned PUTs with size and type limits.
  - Every file is scanned with ClamAV (clamd INSTREAM, job `storage.scan-uploads`) and stays unusable until it is clean. Infected files are deleted and raise a security event and a staff alert.
  - Downloads use presigned URLs that live 5 minutes.
  - Every access to an identity document is audited.
- **Audit.** `audit_logs` is append-only, enforced by a trigger. Database grants do not separate the API role from the owner yet. Each row is linked within a minute into a SHA-256 hash chain kept in the append-only `audit_chain` table; the hashing is SQL (`audit_chain_extend`, `audit_chain_verify`). The chain is verified every six hours and on demand; the check also detects links removed from the end and rows left unlinked. A failure raises a staff alert.
- **Security events.** `security_events` records failed and locked phone codes, refused access and missing MFA, duplicate CNICs, bad webhook signatures, infected files, Keycloak sign-in failures and lockouts, and audit-chain checks. A job alerts staff with `audit.read` when the `security.*` thresholds are passed.
- **Client IP.** The portal forwards the visitor's IP with a shared secret (`PORTAL_PROXY_SECRET`); the API trusts the header only when the secret matches, and `TRUST_PROXY` lists the proxies whose `X-Forwarded-For` is trusted.
- **Child safety.** Guardian consent, restricted child profiles, no child contact details for Ustads, disclosed monitoring, abuse reporting, and retention settings (`retention.*`, applied daily). The retention periods are a business and legal decision; until it is made every period is 0, which keeps data.
- **HTTP.** HTTPS everywhere, helmet, CORS limited to the portal origins, validation on every request, rate limits.
- **Secrets.** Secrets live only in protected environment files on the servers. The LiveKit secret exists only in the backend.

## 10. Localization (§23)

- **Portal:** next-intl with locale-prefixed routes (`/en`, `/ur`). Urdu pages render with `dir="rtl"`.
- **Fonts:** Inter for English; Noto Nastaliq Urdu for Urdu; a verified Quran font for Quranic text, independent of the UI language.
- **Users:** `User.preferredLanguage` chooses the language of emails, SMS and notification templates.
- **API:** errors carry stable codes, and the portal translates them.

## 11. Reliability and NFRs (§29)

- API and worker run as separate containers with restart policies and health checks. Shutdown is graceful.
- Configuration is validated at boot.
- All outbound calls (Keycloak, LiveKit, S3, SMS) have timeouts. Jobs retry with backoff, and jobs that keep failing go to a dead-letter queue and raise an alert.
- **Monitoring:**
  - structured pino logs carrying the request ID;
  - Prometheus metrics with Grafana dashboards;
  - Sentry for errors;
  - uptime monitoring.
- **Backups:** daily full backups plus WAL archiving with pgBackRest to object storage, giving point-in-time recovery (RPO 15 minutes, RTO 4 hours). A restore is tested every month (AC-36).
- **Targets:** standard API P95 ≤ 500 ms; classroom join P95 ≤ 10 s; 1,000 concurrent users; 100 concurrent one-to-one classrooms. Capacity is confirmed with k6 load tests (AC-37).
- **Tests:**
  - unit tests for domain rules;
  - integration and e2e tests against real PostgreSQL and Redis (Testcontainers);
  - Playwright for portal journeys, including Urdu RTL;
  - k6 for load.
  - Test runner: Vitest, the NestJS 12 default with a Jest-compatible API, used instead of the PRD's Jest.

## 12. Deployment (§29, §37)

Three environments: development, staging (QA and UAT) and production. Production stage 1 runs on Contabo with Docker Compose:

| Machine                | Runs                                                                                                         |
| ---------------------- | ------------------------------------------------------------------------------------------------------------ |
| VPS app                | Nginx, portal, api, worker, Keycloak, Redis, ClamAV                                                          |
| VPS db                 | PostgreSQL 18 (databases `quranclass` and `keycloak`), pgBackRest. Private network only                      |
| VPS media              | LiveKit server with its embedded TURN, behind Caddy (docs/MEDIA.md). Own IP address for TURN over TLS on 443 |
| Contabo Object Storage | documents, payment proofs, CMS media, backups                                                                |

- **Domains:** `www.` public site, `app.` student and Ustad portal, `admin.` admin portal, `api.` backend, `auth.` Keycloak, `rtc.` media.
- **Cloudflare** proxies everything except `rtc.` and the TURN host, which must be reached directly.
- **CI/CD:** GitHub Actions runs lint, typecheck, tests and the build, then deploys tagged images. Migrations run as a separate step before the new API starts.
- **Media firewall:** `80/tcp` (ACME), `443/tcp` (signalling and TURN/TLS), `7881/tcp`, `3478/udp`, `50000-60000/udp` (docs/MEDIA.md).
- **As built:** `docker-compose.prod.yml` (profiles `app`, `db`, `media`), with runbooks in [ops/](ops/README.md): deployment, backup and restore, observability. The portal serves every area from `www.`. `app.` and `admin.` redirect there, so there is one origin and one session cookie. Redis is not deployed until the code uses it (§13.1).

## 13. Delivery order (§33 Phase 1)

| #   | Workstream                                                                                                                                                            | State                                                              |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| 1   | Architecture and auth: config, errors, Keycloak token verification, DB-backed roles and permissions, audit, settings                                                  | done                                                               |
| 2   | Registration (student, parent, phone OTP, consent) and Ustad application, verification, interviews, ranking                                                           | done                                                               |
| 3   | Marketplace, availability, catalog and packages                                                                                                                       | done                                                               |
| 4   | Booking requests, agreements, sessions, calendar                                                                                                                      | done                                                               |
| 5   | Payments, ledger, commission, earnings, payouts, refunds                                                                                                              | done                                                               |
| 6   | Live classroom, attendance, moderation: network test, TURN, lesson and reading-position sync, screen share, chat, end class, attendance reconciliation, observer view | done                                                               |
| 7   | LMS: curriculum, lesson-type assessments, homework, placement, revision, Hifz exams, certificates with QR, Quran reader                                               | done; Quran text waits for a licensed edition and scholar sign-off |
| 8   | Notifications (email, SMS, WhatsApp, web push, templates, delivery history), support, CMS, announcements, admin dashboards, reports and CSV exports                   | done; providers need production credentials                        |
| 9   | Finance additions: adjustments (maker-checker), disputes, unapplied payments, reconciliation, statements and receipts, credits, settlement cycles                     | done                                                               |
| 10  | Operations: Dockerfiles, production compose, nginx, CI and deploy workflows, pgBackRest backups, Sentry, Prometheus and Grafana, CSP                                  | done; hosting not chosen                                           |
| 11  | QA: unit tests (461), product e2e script (111 checks), Playwright smoke suite                                                                                         | done for the scripted flows                                        |
| 12  | Security review (code review done 2026-12-08, see PRD-ALIGNMENT §3.2), real-device and load tests, pilot                                                              | partly                                                             |

### 13.1 Built differently from this document

- **Events and jobs run on PostgreSQL, not BullMQ.** Domain events go through a transactional outbox (`outbox_events`); a dispatcher claims rows with `FOR UPDATE SKIP LOCKED` and records each handler in `event_handlings`, so database effects happen once. Recurring jobs run through `JobRunner` (`RUN_JOBS=true`), each safe to run on several processes. Redis holds only the shared rate-limit counters (when `REDIS_URL` is set); it can host BullMQ later if volume needs it.
- **No WebSocket gateway.** In-class sync (today's lesson, reading position, chat) travels as LiveKit data messages inside the room; chat is also saved through the API so observers and staff can read it. Outside the classroom the monitoring board, notifications and class lists poll. The gateway in section 3 is not built; add it only if polling proves too slow or too costly.
- **Attendance reconciliation.** Webhooks can arrive late or not at all, so the attendance job (`classes.attendance`) also checks open rooms against LiveKit's participant list (`ListParticipants`) and the clients' heartbeats before it decides a session. `ATTENDANCE_RECONCILE` defaults to `true`. Set it to `false` only for scripted e2e runs (`scripts/dev/e2e-product.mjs`) that post synthetic webhooks with no real participants in the room.
- **Rate limits key on the user**, falling back to the IP for public routes, because many mobile users in Pakistan share carrier IPs. Counters live in Redis when `REDIS_URL` is set, so several API copies share one limit; without it they are in memory per process (development, tests, a single API copy).

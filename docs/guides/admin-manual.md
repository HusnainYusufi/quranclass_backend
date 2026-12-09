# Admin manual

> Urdu translation pending.

This manual is for Quran Class staff. The admin area is at `/admin`. Staff sign in with a password **and** a one-time code from an authenticator app. The second factor is required for every staff account.

## 1. Access and roles

The sidebar shows only the modules your permissions allow. A super admin sees everything. Roles and their permissions are managed under **Staff and roles** (`/admin/staff/roles`).

| Module               | Address                | Opened by any of                                      |
| -------------------- | ---------------------- | ----------------------------------------------------- |
| Dashboard            | `/admin`               | every staff member                                    |
| Teacher applications | `/admin/applications`  | `teacher_applications.review`                         |
| Interviews           | `/admin/interviews`    | `interviews.manage`                                   |
| Ustads               | `/admin/ustads`        | `teachers.approve`, `teachers.manage`                 |
| Students             | `/admin/students`      | `students.read`                                       |
| Bookings             | `/admin/bookings`      | `bookings.manage`                                     |
| Agreements           | `/admin/agreements`    | `bookings.manage`, `teachers.manage`, `audit.read`    |
| Payments             | `/admin/payments`      | `payments.verify`, `ledger.read`                      |
| Payouts and refunds  | `/admin/payouts`       | `payouts.manage`, `refunds.manage`                    |
| Live monitoring      | `/admin/monitoring`    | `classes.monitor`                                     |
| Catalog              | `/admin/catalog`       | `catalog.manage`, `coupons.manage`, `settings.manage` |
| Curriculum           | `/admin/curriculum`    | `curriculum.manage`, `assessments.review`             |
| Certificates         | `/admin/certificates`  | `certificates.approve`                                |
| Support              | `/admin/support`       | `support.handle`, `support.safeguarding`              |
| Website              | `/admin/cms`           | `cms.manage`                                          |
| Notifications        | `/admin/notifications` | `settings.manage`, `support.handle`, `audit.read`     |
| Integrations         | `/admin/integrations`  | `settings.manage`, `support.handle`, `audit.read`     |
| Reviews              | `/admin/reviews`       | `reviews.moderate`                                    |
| Staff and roles      | `/admin/staff`         | `staff.manage`                                        |
| Settings             | `/admin/settings`      | `settings.manage`                                     |
| Audit log            | `/admin/audit`         | `audit.read`                                          |
| Reports              | `/admin/reports`       | `reports.read`                                        |

Some actions inside a module need an extra permission:

- viewing CNIC images: `teacher_documents.read`;
- ending a live class: `classes.terminate`;
- safeguarding tickets: `support.safeguarding`.

Every action that changes data is recorded in the audit log with your name, the time and, where asked, your reason. Write reasons as if a parent will read them later.

The **Dashboard** (`/admin`) shows today's desk:

- applications to review;
- payments to verify;
- live classes;
- open tickets.

## 2. Teachers

### Applications (`/admin/applications`)

Open an application (`/admin/applications/<id>`) to review it:

- **Profile and documents:** open each document in the viewer. Uploads are virus-scanned before they can be opened. Revealing a full CNIC number is logged.
- **Verification checks:** record each check (identity, qualifications, references, safeguarding) as passed or failed.
- **Ask for documents** if something is missing. The applicant sees **We need a few more documents**.
- **Move to interview** when the checks pass, or **reject** with a reason. A rejected applicant can apply again after the waiting period set in **Settings**.

### Interviews (`/admin/interviews`)

Schedule interviews, join them at the set time, and score recitation, Tajweed and teaching against the seven criteria. The safeguarding question must pass. The score suggests a rank. The final decision, rank and rates are set on the application.

### Ustads (`/admin/ustads`)

- **Directory:** status, rank and rating for every Ustad. Open one (`/admin/ustads/<id>`) to:
  - re-rank them;
  - suspend or deactivate them;
  - view their documents and bookings.
- **Changes** (`/admin/ustads/changes`): Ustads' requests to change public details or documents. Approve or reject each with a reason.
- **Rate proposals** (`/admin/ustads/rate-proposals`): new rates an Ustad proposed. Approve or reject.
- **Safeguarding suspension:** use it only when a child may be at risk. It takes effect at once:
  - Rooms close.
  - Upcoming classes are cancelled.
  - Families are told without the reason.
  - A child-safety ticket opens.

  The reason is recorded in the audit log and never shown to the Ustad.

## 3. Learners and bookings

- **Students** (`/admin/students`): learners and their guardians, bookings and progress. Read-only unless you hold `students.manage`.
- **Bookings** (`/admin/bookings`): every booking and its journey. Open one for its schedule, billing periods and history.
  - **Requests** (`/admin/bookings/requests`): requests waiting for an Ustad. Watch for those about to expire. Ustads accept or decline them, not staff.
  - **Cancellations** (`/admin/bookings/cancellations`): cancellation requests. Approve or reject each one. Refunds follow the agreement's terms.
- **Agreements** (`/admin/agreements`): the register of booking agreements. Each keeps the terms both sides saw when the booking was made; later price or policy changes do not alter it. Open one (`/admin/agreements/<id>`) for the full terms and who accepted them, and when. Ustad agreements are accepted when applying and on approval.
- **Student actions** (`/admin/students/<id>`, needs `students.manage`): suspend or restore a learner account, archive a child profile, or close an account. Suspending a learner opens a staff ticket so someone follows up.

## 4. Money

### Payments (`/admin/payments`)

The queue lists payment proofs, oldest first.

1. Open a payment (`/admin/payments/<id>`). Compare the amount, transaction ID and time with the receiving account's statement.
2. **Verify payment** only after you see the money in the account. The booking is then confirmed.
3. **Reject payment proof**, with a reason the payer will see, if the money did not arrive or the details do not match.

If the same receipt file was used before, the page warns **This proof file was used before**. Treat that as possible fraud: check with the payer before verifying.

- **Invoices** (`/admin/payments/invoices`): all invoices. An invoice can be refunded from its page, or a dispute opened on it.
- **Ledger** (`/admin/payments/ledger`): the double-entry ledger, read-only.
- **Reconciliation** (`/admin/payments/reconciliation`): money in and out of each receiving account for a period, to check against bank statements. Payments verified before their receiving account was recorded are listed separately: open each one and note where the money went.
- **Unapplied payments** (`/admin/payments/unapplied`): money received for invoices that no longer need it, such as a payment that arrived after its booking was released. **Settle** each one: refund it, or turn it into credit for the payer.
- **Disputes** (`/admin/payments/disputes`): payments a learner or bank has questioned. Opening a dispute marks the invoice disputed and holds its Ustad earnings; staff and the payer are told. **Resolve** with an outcome: held earnings are released unless you refund or credit the payer.
- **Statements:** a payer's statement (`/admin/payments/statements/payers/<userId>`) and an Ustad's statement (`/admin/payments/statements/ustads/<teacherId>`), to print or download as CSV when someone asks for their records.

### Payouts and refunds (`/admin/payouts`)

- **Withdrawals:** oldest first.
  1. **Approve** the withdrawal.
  2. Send the money from the platform's bank or wallet.
  3. **Record the transfer** with its reference.

  Reject with a reason if needed. The amount returns to the Ustad's balance.

- **Refunds** (`/admin/payouts/refunds`): pay each refund to the payer, then **Record the refund** with how you sent it.
- **Settlement:** withdrawals are grouped by settlement cycle. Several can be approved together. Attach the transfer proof when you record each one; the Ustad is told when a withdrawal is approved and when it is paid.
- **Adjustments** (`/admin/payouts/adjustments`): corrections to Ustad earnings, learner credit or the ledger. One staff member requests an adjustment with a reason; a **different** staff member approves or rejects it. Nothing posts to the ledger until it is approved.

### Catalog (`/admin/catalog`)

| Page                                                 | Contents                                                                                                    |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Catalog                                              | Packages learners can book. Prices come from each Ustad's approved rates unless a package has a fixed price |
| Commission (`/admin/catalog/commission`)             | Commission rules. A change applies to new earnings only                                                     |
| Coupons (`/admin/catalog/coupons`)                   | Discount codes, each with a use limit per payer                                                             |
| Holidays (`/admin/catalog/holidays`)                 | Platform-wide days off, in Pakistan time. Nothing can be booked on them                                     |
| Payment accounts (`/admin/catalog/payment-accounts`) | The bank and wallet accounts payers see on invoices, in this order. Deactivate an account before closing it |

## 5. Classes and learning

### Live monitoring (`/admin/monitoring`)

The board shows active, waiting and missed classes. **Sessions** (`/admin/monitoring/sessions`) holds the history.

- **Observe:** open a live class and give a reason. You join hidden and listen-only. The Ustad and student do not see you. Every visit is logged, and families are told in advance that classes may be observed.
- **End a class** (needs `classes.terminate`): for a safety or conduct concern. Give the reason.

### Curriculum (`/admin/curriculum`)

- **Curricula:** the courses and their lessons. Open one (`/admin/curriculum/<id>`) to edit it.
- **Assessments** (`/admin/curriculum/assessments`): review assessments that need staff sign-off.
- **Hifz exams** (`/admin/curriculum/hifz-exams`): schedule a Hifz exam for a learner with an examiner. The examiner records the results on the exam's page (`/admin/curriculum/hifz-exams/<id>`). A passed exam is the written academic assessment a Hifz certificate needs. Exams can be cancelled with a reason.
- **Mushaf editions** (`/admin/curriculum/mushaf`): Quran text is imported from a licensed source with the import script (`scripts/quran/import-mushaf.ts`). An academic reviewer checks each edition here and **verifies** it before learners can read it; a verified edition can be **withdrawn**. Until an edition is verified, the learner's Quran reader shows bookmarks only.
- **Learner report** (`/admin/curriculum/learners/<id>`): one learner's attendance, mistakes and milestones, programs, revision, Hifz exams and certificates.

Quranic text comes only from the imported Mushaf editions. Never type or paste verses by hand.

### Certificates (`/admin/certificates`)

Approve certificates before they are issued. Hifz certificates need a written academic assessment first. Each certificate carries a QR code that opens its public verification page. Revoke a certificate with a reason if needed. A revoked certificate shows as withdrawn on its public verification page.

## 6. Support and trust

### Support (`/admin/support`)

Tickets are grouped into queues:

- **New**
- **Mine**
- **Unassigned**
- **In progress**
- **Waiting**
- **Resolved**
- **All**
- **Safeguarding**

Open a ticket (`/admin/support/<id>`) to assign it, reply, change its priority or status, or link it to a booking. Select several tickets in a list to assign them or change their status together. For a complaint about an Ustad, record the **Complaint finding** once you have looked into it: verified or not. Verified complaints count against the Ustad's quality score.

- **Child safety tickets** are visible only to staff with `support.safeguarding`. Handle them the same day. If a child may be in danger, follow the safeguarding policy and suspend the Ustad from their profile.
- **Contact messages** (`/admin/support/contact`): messages from the public contact form. Reply, add an internal note, then mark each one handled or spam. Safeguarding messages go only to trained staff.

### Reviews (`/admin/reviews`)

Learners' reviews of Ustads go live as soon as they are posted, with an overall rating and sub-ratings. Hide only abuse, personal details, or reviews about something other than the class. Restore a review that was hidden by mistake. Reviews cannot be edited. Whether reviews appear on the public site at all is a setting.

While observing a class, moderators can **Rate this class**. These ratings, reviews, attendance and verified complaints make up each Ustad's quality score, shown on the Ustad's admin page.

### Website (`/admin/cms`)

- **Pages:** legal pages and other site pages.
- **Blog:** create posts (**New**), then edit or publish them.
- **FAQs.**
- **Testimonials:** publish only real testimonials, with the person's written permission. Never write one yourself.
- **Announcements** (`/admin/cms/announcements`): notices shown on learner, parent and Ustad dashboards once published, between their start and end times. Write them in English, and in Urdu if you can. Choose who sees them and, if needed, limit them to users of one language.

The booking agreement shown to families comes from the CMS page `booking-agreement`. Legal pages (`/legal/<slug>`) and other site pages are edited the same way. Their wording must come from the business and its legal adviser.

Content starts as a draft. Someone other than the author must approve it before it is published, or send it back with a note.

### Notifications (`/admin/notifications`)

- **Delivery history:** every message sent by email, SMS, push or WhatsApp, with its status. Open one (`/admin/notifications/<id>`) to see what was sent. Failed and skipped messages can be sent again.
- **Templates** (`/admin/notifications/templates`): change the English or Urdu title and text of any message. Copy placeholders exactly, with the braces; any other placeholder is refused. The preview fills them with sample data and sends nothing. Each save is a new version; **Reset** returns to the built-in text.

### Integrations (`/admin/integrations`)

The live status of each provider: email, SMS, WhatsApp, browser push, file storage, virus scanning, live classes (LiveKit), sign-in (Keycloak), shared rate limits (Redis) and error reporting (Sentry), with messages sent, failed and skipped in the last 24 hours. **Send me a test** checks a channel; test messages go only to you. Provider credentials are set on the servers, not here.

## 7. Administration

- **Staff and roles** (`/admin/staff`):
  - **Invite staff**: the person gets an email to set a password and an authenticator app. Give each person the roles they need. Remove access on someone's last day.
  - Under **Roles** (`/admin/staff/roles`), see and edit what each role allows.
  - Give the fewest permissions that let a person do their job.
- **Settings** (`/admin/settings`): the policies the platform runs on. Examples: the age above which a learner needs no guardian, the reapply waiting period, interview scoring weights, payment deadlines, hold periods and feature switches. Changes apply at once and are recorded in the audit log. Change them only with the owner's agreement.
- **Audit log** (`/admin/audit`): who did what, when and why. Filter by person, action or record.
  - **Security** (`/admin/audit/security`) lists security events: failed sign-ins, infected uploads, access to sensitive data.
  - **Verify** checks that the log has not been altered.
- **Reports** (`/admin/reports`): the overview shows business health for the last few days (KPIs). Each report has a date range and filters:
  - **Classes**, **Finance** and **Teachers**;
  - **Acquisition**: learners from registration to a paid booking, and Ustad applications by outcome;
  - **Bookings**;
  - **Retention**: renewals;
  - **Utilization**: booked against offered hours;
  - **Support**: tickets opened and resolved, first-response and resolution times, and complaints about Ustads;
  - **Reviews**;
  - **Learners**, with a page per learner (`/admin/reports/learners/<id>`).
- **Exports** (`/admin/reports/exports`): download payments, invoices, withdrawals, bookings, learners, Ustads, support tickets or reviews as CSV. Each export also needs the permission for that area, for example `payments.verify` for payments. Without dates an export covers the last 90 days, at most 10,000 rows. Every download is recorded in the audit log, because exports contain personal data.

## 8. Daily checklist

1. Payments to verify: clear the queue at least twice a day, so classes are confirmed quickly.
2. Child safety and other urgent tickets.
3. Withdrawals waiting for approval.
4. Applications, Ustad change requests and rate proposals.
5. Disputes and unapplied payments; adjustments waiting for a second approver.
6. The live board during peak class hours: look for missed classes and connection problems.
7. Failed messages under **Notifications**, and any provider shown as down under **Integrations**.

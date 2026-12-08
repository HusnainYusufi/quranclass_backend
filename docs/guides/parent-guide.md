# Parent guide

> Urdu translation pending.

This guide is for parents and guardians who book and pay for their children's classes. Each child has their own Ustad, schedule and progress, all managed from your account.

## 1. Create your account

1. Choose **Sign in** (`/signin`) and create an account.
2. In the welcome steps (`/onboarding`):
   1. Verify your mobile number with the SMS code.
   2. Choose **I am a parent**.
   3. Fill in **About you**.
   4. Accept the agreements.
3. You arrive at **Your family** (`/app/parent`).

## 2. Add your children

On **Your family**, choose **Add a child**, then enter:

- the child's full name, date of birth and gender;
- **What should they learn?** and their **current level**;
- the monitoring agreement: authorised staff may listen to your child's classes for quality and safety. Visits are logged and classes are not recorded. This agreement is required.

Add each child separately. They appear under **Children** with their age.

Open a child (`/app/parent/children/<id>`) to see their day at a glance: today's or the next lesson, the next class, attendance, revision due and open homework. The page links to the child's **Lessons**, **Progress**, **Quran**, **Certificates** and **Classes**, and shows their programs, Hifz exams and a learner report.

- **Edit** a child's details from their page.
- **Archive** a child who has stopped learning. Archived profiles cannot be booked or join classes. Their history is kept, and you can restore them at any time.

If your teenager created their own account and named you as guardian, you receive a link (`/guardian-consent/<token>`). Open it, sign in, and confirm or decline. They can book only after you confirm.

## 3. Book classes for a child

1. Open **Find an Ustad** (`/ustads`). Filter by subject, language, fee, and a female or male teacher. Many families choose a female Ustad for daughters.
2. On the Ustad's profile, choose **Book classes**.
3. Under **Who is learning**, choose the child.
4. Then choose the plan, the weekly times, the first class time and an optional note.
5. **Preview the agreement**, then **Send request**.

The rest of the journey is the same as for a student ([student guide §3–4](student-guide.md#3-book-classes)):

1. The Ustad accepts.
2. You accept the agreement.
3. You pay the invoice by JazzCash, Easypaisa or bank transfer.
4. You upload the receipt on the invoice page.
5. Finance confirms the payment, and the classes are confirmed.

Pay only to the accounts shown on the invoice. Never send money to an Ustad directly.

## 4. Classes

Your learning sections are the same as a student's: **Overview**, **Classes**, **Bookings**, **Invoices**, **Progress**, **Certificates** and **Support**. Each lists all your children, with the child's name on each item.

- **Joining:** your child joins from **Classes** (`/app/classes`), then the class, then **Join the class**. The room opens a few minutes before the start. Sit with younger children for their first classes to help with the camera and microphone.
- **Moving a class:** use **Move this class** on the class page. If the Ustad proposes a new time, you accept it or keep the original.
- **Changing the weekly times:** on the booking page, under **Weekly class times**, propose new times from a start date. Every booked class from that date moves once the Ustad accepts. If the Ustad proposes new times, accept or decline them there.
- **Days away:** open **Time off** (`/app/time-off`) and choose the child, then add the days (travel, exams). New monthly periods skip them, and the Ustad is told.
- **Problems:** use **Report a problem** on the class page.

## 5. Safety

- Classes are one-to-one, in the platform's own classroom. They are not recorded.
- Authorised staff may listen to classes for safety and quality, without being seen. Every visit is logged, and you agreed to this when adding the child.
- To report a concern about a child's safety, open **Support**, then a new ticket with the category **Child safety**. Only the safeguarding team sees it. If a child is in immediate danger, contact the police or local emergency services first.
- Never share personal contact details with an Ustad, and never move classes to another app.

## 6. Progress and certificates

**Progress** (`/app/progress`) shows each child's:

- memorization by juz;
- surahs in progress;
- recent assessments and averages;
- assignments to practise.

- **Academic statement** (`/app/progress/statement`): one printable page per child with Quran progress, attendance, programs and assessments. Choose the child at the top.
- **Lessons** (`/app/lessons`): today's lesson and homework for each child.
- **Quran** (`/app/quran`): the Mushaf reader with bookmarks per child. The text appears once a licensed edition has been checked by the academy's scholars.

**Certificates** (`/app/certificates`) lists certificates your children have earned. Each has a QR code and can be verified by anyone at `/verify/<code>`.

## 7. Invoices and credit

- **Receipt:** open a paid invoice and choose **Receipt** (`/app/invoices/<id>/receipt`) to print or save it.
- **Statement** (`/app/invoices/statement`): all invoices, payments, refunds and credit in a date range, to print or download as CSV.
- **Credit** (`/app/invoices/credits`): credit from cancellations, missed classes and refunds taken as credit. It can pay any open invoice.

## 8. Notifications, support and your account

- Booking, payment and class updates arrive in **Notifications** (`/app/notifications`). Choose how each kind reaches you (in the app, email, SMS) in **How we reach you** (`/app/settings/notifications`).
- **Support** (`/app/support`): payment, booking, refund, technical or general questions, and complaints about an Ustad.
- **Reviews:** rate an Ustad from the booking page. Your first name only is shown.
- **Settings** (`/app/settings`): your details, language, time zone, photo, mobile number and agreements. **Close account** is at the bottom; child profiles for which you are the only guardian close with it.

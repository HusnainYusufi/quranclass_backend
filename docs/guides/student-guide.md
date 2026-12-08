# Student guide

> Urdu translation pending.

This guide covers learning on Quran Class with your own account: creating it, booking an Ustad, paying, joining classes and following your progress. Parents booking for children should read the [parent guide](parent-guide.md).

## 1. Create your account

1. Open the website and choose **Sign in** (`/signin`). Create an account with your email, or with Google if offered.
2. Complete the welcome steps (`/onboarding`). It takes about two minutes:
   - **Verify your mobile number.** Enter the code sent by SMS.
   - **How will you use Quran Class?** Choose **I am learning**.
   - **About you**, then **Your learning**: what you want to learn and your current level. If you are under the minimum age, you are asked for a parent or guardian. They receive a link (`/guardian-consent/<token>`) and must confirm before you can book.
   - **Agreements:** read and accept the terms and the privacy notice.
3. You arrive at your learning overview (`/app/student`).

Your learning area has these sections: **Overview**, **Classes**, **Bookings**, **Invoices**, **Progress**, **Lessons**, **Quran**, **Certificates**, **Support**. Your account details are under **Settings** (`/app/settings`).

## 2. Find an Ustad

Open **Find an Ustad** (`/ustads`). Every Ustad listed was interviewed, assessed and approved. Filter by:

- what you want to learn;
- language;
- rank and fee;
- whether you prefer a female or a male teacher.

Open a profile (`/ustads/<id>`) to see the Ustad's introduction, qualifications, reviews and available times.

If a profile says **New bookings are paused**, the Ustad is not taking new students right now.

## 3. Book classes

From a profile, choose **Book classes** (`/app/book/<ustad>`):

1. **Who is learning:** you, or one of your children if you also added any.
2. **Choose a plan:** the course and package (classes per week, class length).
3. **Your weekly times:** pick from the Ustad's open times. Times are shown in your time zone.
4. **Pick a time** for the first class.
5. **A note for the Ustad** (optional).
6. **Preview the agreement** to see the terms before sending, then **Send request**.

The request page (`/app/bookings/requests/<id>`) shows its progress:

1. **Request sent.**
2. **The Ustad accepts.** If the Ustad declines, you see the reason and can choose another time or Ustad. If they do not reply in time, the request closes and nothing is charged. You can withdraw a request while it waits.
3. **You accept the agreement.**
4. **You pay.**
5. **Classes confirmed.**

## 4. Pay an invoice

Open **Invoices** (`/app/invoices`) and the invoice (`/app/invoices/<id>`):

1. **Send the payment.** Transfer the exact total by JazzCash, Easypaisa or bank transfer to one of the accounts shown on the invoice. Keep the receipt or take a screenshot.
2. **Tell us you've paid:** choose how you paid, then enter the transaction ID exactly as your bank or wallet shows it and the date and time of the payment. Attach the receipt or a screenshot.
3. The invoice shows **We're checking your payment**. The finance team confirms the money arrived, usually within one working day. Then your classes are confirmed.

Pay only to the accounts shown on the invoice, never to an Ustad directly. If a payment cannot be confirmed, the invoice says why. Check the transaction ID and receipt, then send them again. If a payment is overdue, classes pause until it is paid.

### Receipts, statements and credit

- **Receipt:** once a payment is confirmed, open the invoice and choose **Receipt** (`/app/invoices/<id>/receipt`). Print it or save it as a PDF.
- **Statement** (`/app/invoices/statement`): every invoice, payment, refund and credit in a date range. Print it or download it as a CSV file.
- **Credit** (`/app/invoices/credits`): credit comes from cancellations, missed classes and refunds taken as credit. Use it on any open invoice. The page shows your balance and every change to it.

## 5. Join a class

**Classes** (`/app/classes`) lists your classes as a list or a calendar. Open a class (`/app/classes/<id>`), then **Join the class**.

- The room opens a few minutes before the start time. If you arrive early, the page opens the room by itself when it is time.
- Before joining, the pre-join screen checks your camera, microphone and connection. Allow camera and microphone when the browser asks.
- **In class:**
  - You see the time elapsed and the time remaining.
  - The lesson panel shows today's lesson.
  - If your connection is weak, video pauses by itself so the recitation stays clear (**Audio only**). Video comes back when the connection recovers.
- Classes are not recorded. Authorised staff may listen for safety and quality. Every visit is logged.
- **Report a problem** from the class page or inside the room if something is wrong.

### Move or skip classes

- **Move one class:** on the class page, choose **Move this class** and propose a new time. The Ustad accepts or keeps the original time. If the Ustad proposes a move, you accept it or keep the original time.
- **Days away** (travel, exams): add them under **Time off** (`/app/time-off`). New monthly periods skip those days, and the Ustad is told.
- **Change the weekly times:** on the booking page (`/app/bookings/<id>`), under **Weekly class times**, choose **Propose new weekly times** and a start date. The page shows which booked classes would move. Once the Ustad accepts, every class from that date moves. The Ustad can also propose new times; you accept or decline with a reason.
- **Cancel a booking:** from the booking page (`/app/bookings/<id>`). The agreement's cancellation terms apply.

### Review your Ustad

On the booking page, rate your classes and write a short review. It is shown on the Ustad's profile with your first name only. You can update it later. Our team hides only reviews that break the rules.

## 6. Progress and certificates

- **Progress** (`/app/progress`):
  - memorization by juz;
  - surahs in progress;
  - recent assessments and averages;
  - **To practise**: assignments from your Ustad.
  - **Academic statement** (`/app/progress/statement`): Quran progress, attendance, programs and assessments on one page, ready to print.
- **Lessons** (`/app/lessons`): today's lesson, homework still to do and earlier lessons. The Ustad sets each lesson around class.
- **Quran** (`/app/quran`): read the Mushaf page by page and keep bookmarks by surah and ayah. The text appears only once a licensed edition has been checked by the academy's scholars; until then only bookmarks are available.
- **Certificates** (`/app/certificates`): certificates you have earned. Each has a verification code and a QR code. Anyone can check a certificate at `/verify/<code>`.

## 7. Notifications, support and your account

- **Notifications** (`/app/notifications`): booking updates, payment results, class reminders. Choose how each kind reaches you (in the app, email, SMS) under **How we reach you** (`/app/settings/notifications`).
- **Support** (`/app/support`): open a ticket and follow the replies. Choose the category that fits: payment, booking, refund, technical, a complaint about an Ustad, or general. For a concern about a child's safety, choose **Child safety**: it goes to the safeguarding team only. If a child is in immediate danger, contact the police first.
- **Help** (`/help`) and **FAQ** (`/faq`) answer common questions.
- **Language:** switch between English and Urdu from the language menu.
- **Settings** (`/app/settings`): your name, language, time zone, photo and mobile number (a new number needs a new code), what you agreed to and when, and your password and two-step sign-in. If you need a guardian, Settings also shows them and lets you send a new confirmation link.
- **Close your account:** at the bottom of **Settings**. Open bookings must be cancelled or finished first. Closing signs you out everywhere and stops all messages; class and payment records are kept.

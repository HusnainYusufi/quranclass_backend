import type { NotificationChannel } from '../../../generated/prisma/enums.js';

/**
 * Notification templates (PRD §19), in English and Urdu.
 *
 * Placeholders: `{key}` inserts a data value. Keys ending in `At` are ISO
 * instants, shown in the recipient's time zone; keys ending in `Minor` are
 * money in minor units, shown with `{currency}` (PKR by default).
 * `{key:label}` looks the value up in LABELS, for example `{status:missedLearner}`.
 * `recipientName` is always available.
 *
 * NOTE: the Urdu copy is a first pass and needs review by a native speaker
 * before launch (tone, Quran-teaching terms, honorifics).
 */

export interface TemplateText {
  readonly title: string;
  readonly body: string;
}

export interface TemplateDefinition {
  /** IN_APP is always delivered; EMAIL and SMS follow the user's preferences. */
  readonly channels: readonly NotificationChannel[];
  readonly en: TemplateText;
  readonly ur: TemplateText;
}

const IN_APP: readonly NotificationChannel[] = ['IN_APP'];
const EMAIL: readonly NotificationChannel[] = ['IN_APP', 'EMAIL'];
/** Time-critical: class reminders and payment results. */
const URGENT: readonly NotificationChannel[] = ['IN_APP', 'EMAIL', 'SMS'];

export const TEMPLATES = {
  'teacher_application.received': {
    channels: EMAIL,
    en: {
      title: 'Application received',
      body: 'Thank you, {recipientName}. Your Ustad application has been submitted. We will review it and contact you about the next step.',
    },
    ur: {
      title: 'درخواست موصول ہو گئی',
      body: 'شکریہ {recipientName}۔ استاد بننے کی آپ کی درخواست جمع ہو گئی ہے۔ ہم اس کا جائزہ لے کر اگلے مرحلے کے بارے میں آپ سے رابطہ کریں گے۔',
    },
  },
  'teacher_application.review_needed': {
    channels: EMAIL,
    en: {
      title: 'New Ustad application',
      body: 'An Ustad application is waiting for review.',
    },
    ur: {
      title: 'استاد کی نئی درخواست',
      body: 'استاد کی ایک نئی درخواست جائزے کی منتظر ہے۔',
    },
  },
  'interview.scheduled.applicant': {
    channels: EMAIL,
    en: {
      title: 'Interview scheduled',
      body: 'Your interview is scheduled for {scheduledAt}. Please be on time and test your microphone beforehand.',
    },
    ur: {
      title: 'انٹرویو طے ہو گیا',
      body: 'آپ کا انٹرویو {scheduledAt} کو طے ہے۔ براہِ کرم وقت پر تشریف لائیں اور پہلے سے اپنا مائیک چیک کر لیں۔',
    },
  },
  'interview.scheduled.interviewer': {
    channels: EMAIL,
    en: {
      title: 'Interview assigned to you',
      body: 'You will interview an Ustad applicant on {scheduledAt}.',
    },
    ur: {
      title: 'انٹرویو آپ کے ذمے',
      body: '{scheduledAt} کو ایک استاد امیدوار کا انٹرویو آپ کریں گے۔',
    },
  },
  'teacher.approved': {
    channels: EMAIL,
    en: {
      title: 'Congratulations, you are approved',
      body: 'Your Ustad application is approved. Accept the teacher agreement to publish your profile and start receiving students.',
    },
    ur: {
      title: 'مبارک ہو، آپ کی درخواست منظور ہو گئی',
      body: 'استاد کے طور پر آپ کی درخواست منظور ہو گئی ہے۔ اپنا پروفائل شائع کرنے اور طلبہ کی درخواستیں وصول کرنے کے لیے استاد معاہدہ قبول کریں۔',
    },
  },
  'teacher.rate_proposed.staff': {
    channels: IN_APP,
    en: {
      title: 'New rate proposal',
      body: '{teacherName} has proposed new rates. Review and approve or reject them.',
    },
    ur: {
      title: 'فیس کی نئی تجویز',
      body: '{teacherName} نے نئی فیس تجویز کی ہے۔ جائزہ لے کر منظور یا مسترد کریں۔',
    },
  },
  'teacher.payout_account_added': {
    channels: EMAIL,
    en: {
      title: 'New payout account added',
      body: 'A payout account ending in {accountLast4} was added to your Ustad profile. If you did not do this, contact support at once.',
    },
    ur: {
      title: 'نیا ادائیگی اکاؤنٹ شامل کیا گیا',
      body: 'آپ کے استاد پروفائل میں {accountLast4} پر ختم ہونے والا ادائیگی اکاؤنٹ شامل کیا گیا ہے۔ اگر یہ آپ نے نہیں کیا تو فوراً سپورٹ سے رابطہ کریں۔',
    },
  },
  'teacher.payout_account_default': {
    channels: EMAIL,
    en: {
      title: 'Payout account changed',
      body: 'Your earnings will now be paid to the account ending in {accountLast4}. If you did not do this, contact support at once.',
    },
    ur: {
      title: 'ادائیگی اکاؤنٹ تبدیل ہو گیا',
      body: 'اب آپ کی آمدنی {accountLast4} پر ختم ہونے والے اکاؤنٹ میں بھیجی جائے گی۔ اگر یہ آپ نے نہیں کیا تو فوراً سپورٹ سے رابطہ کریں۔',
    },
  },
  'teacher.rate_approved': {
    channels: EMAIL,
    en: {
      title: 'Your new rates are approved',
      body: 'Your new rates now apply to new bookings. Existing bookings keep the price agreed when they were made.',
    },
    ur: {
      title: 'آپ کی نئی فیس منظور ہو گئی',
      body: 'آپ کی نئی فیس اب نئی بکنگز پر لاگو ہو گی۔ پہلے سے موجود بکنگز اسی فیس پر رہیں گی جو ان کے وقت طے ہوئی تھی۔',
    },
  },
  'teacher.rate_rejected': {
    channels: EMAIL,
    en: {
      title: 'Your rate proposal was not approved',
      body: 'Your current rates stay in place. Reason: {reason}',
    },
    ur: {
      title: 'فیس کی تجویز منظور نہیں ہوئی',
      body: 'آپ کی موجودہ فیس برقرار رہے گی۔ وجہ: {reason}',
    },
  },
  'booking_request.received': {
    channels: EMAIL,
    en: {
      title: 'New booking request',
      body: '{studentName} has requested classes with you. Please accept or decline before the request expires.',
    },
    ur: {
      title: 'کلاس کی نئی درخواست',
      body: '{studentName} نے آپ سے کلاسز کی درخواست کی ہے۔ درخواست کی مدت ختم ہونے سے پہلے قبول یا مسترد کریں۔',
    },
  },
  'booking_request.sent': {
    channels: IN_APP,
    en: {
      title: 'Request sent',
      body: 'Your request has been sent to {teacherName}. You will be notified when they respond.',
    },
    ur: {
      title: 'درخواست بھیج دی گئی',
      body: 'آپ کی درخواست {teacherName} کو بھیج دی گئی ہے۔ جواب آنے پر آپ کو اطلاع دی جائے گی۔',
    },
  },
  'booking_request.accepted': {
    channels: EMAIL,
    en: {
      title: '{teacherName} accepted your request',
      body: 'Please review and accept the agreement, then pay the invoice to confirm your classes.',
    },
    ur: {
      title: '{teacherName} نے آپ کی درخواست قبول کر لی',
      body: 'براہِ کرم معاہدہ دیکھ کر قبول کریں، پھر کلاسز کی تصدیق کے لیے انوائس کی ادائیگی کریں۔',
    },
  },
  'booking_request.declined': {
    channels: EMAIL,
    en: {
      title: 'Request declined',
      body: '{teacherName} could not accept your request. Reason: {reason}. You can choose another Ustad.',
    },
    ur: {
      title: 'درخواست قبول نہیں ہو سکی',
      body: '{teacherName} آپ کی درخواست قبول نہیں کر سکے۔ وجہ: {reason}۔ آپ کسی اور استاد کا انتخاب کر سکتے ہیں۔',
    },
  },
  'booking_request.expired.requester': {
    channels: EMAIL,
    en: {
      title: 'Request expired',
      body: '{teacherName} did not respond in time, so your request expired. You can send a new request or choose another Ustad.',
    },
    ur: {
      title: 'درخواست کی مدت ختم',
      body: '{teacherName} کی جانب سے بروقت جواب نہ آنے پر آپ کی درخواست کی مدت ختم ہو گئی۔ آپ نئی درخواست بھیج سکتے ہیں یا کسی اور استاد کا انتخاب کر سکتے ہیں۔',
    },
  },
  'booking_request.expired.ustad': {
    channels: IN_APP,
    en: {
      title: 'A request expired',
      body: 'A booking request from {studentName} expired before you responded.',
    },
    ur: {
      title: 'ایک درخواست کی مدت ختم ہو گئی',
      body: '{studentName} کی کلاس کی درخواست آپ کے جواب سے پہلے ختم ہو گئی۔',
    },
  },
  'booking.confirmed.learner': {
    channels: EMAIL,
    en: {
      title: 'Classes confirmed',
      body: 'Your classes with {teacherName} are confirmed. You can see the schedule in your dashboard.',
    },
    ur: {
      title: 'کلاسز کی تصدیق ہو گئی',
      body: '{teacherName} کے ساتھ آپ کی کلاسز کی تصدیق ہو گئی ہے۔ شیڈول آپ کے ڈیش بورڈ میں موجود ہے۔',
    },
  },
  'booking.confirmed.ustad': {
    channels: EMAIL,
    en: {
      title: 'New student confirmed',
      body: 'Your classes with {studentName} are confirmed and on your schedule.',
    },
    ur: {
      title: 'نئے طالب علم کی تصدیق',
      body: '{studentName} کے ساتھ آپ کی کلاسز کی تصدیق ہو گئی ہے اور آپ کے شیڈول میں شامل ہیں۔',
    },
  },
  'booking.expired.payer': {
    channels: EMAIL,
    en: {
      title: 'Booking expired',
      body: 'Payment was not completed in time, so the reserved class times with {teacherName} were released.',
    },
    ur: {
      title: 'بکنگ کی مدت ختم',
      body: 'مقررہ وقت میں ادائیگی مکمل نہ ہونے کی وجہ سے {teacherName} کے ساتھ مخصوص کلاس اوقات ختم کر دیے گئے ہیں۔',
    },
  },
  'booking.expired.ustad': {
    channels: IN_APP,
    en: {
      title: 'Booking released',
      body: 'A booking expired unpaid and its class times are free again.',
    },
    ur: {
      title: 'بکنگ ختم',
      body: 'ادائیگی نہ ہونے کی وجہ سے ایک بکنگ ختم ہو گئی اور اس کے اوقات دوبارہ دستیاب ہیں۔',
    },
  },
  'booking.cancelled': {
    channels: EMAIL,
    en: {
      title: 'Booking cancelled',
      body: 'A booking has been cancelled. Reason: {reason}. Its upcoming classes are cancelled.',
    },
    ur: {
      title: 'بکنگ منسوخ',
      body: 'ایک بکنگ منسوخ کر دی گئی ہے۔ وجہ: {reason}۔ اس کی آنے والی کلاسز منسوخ ہو گئی ہیں۔',
    },
  },
  'booking.renewal_due': {
    channels: EMAIL,
    en: {
      title: 'Time to renew',
      body: 'Your monthly classes are ending soon. Pay the renewal invoice to keep your class times.',
    },
    ur: {
      title: 'تجدید کا وقت',
      body: 'آپ کی ماہانہ کلاسز جلد ختم ہو رہی ہیں۔ اپنے کلاس اوقات برقرار رکھنے کے لیے تجدید کی انوائس ادا کریں۔',
    },
  },
  'booking.past_due': {
    channels: EMAIL,
    en: {
      title: 'Renewal not paid',
      body: 'Your monthly renewal was not paid in time, so the upcoming classes were released. Pay or contact support to continue.',
    },
    ur: {
      title: 'تجدید کی ادائیگی نہیں ہوئی',
      body: 'آپ کی ماہانہ تجدید کی ادائیگی وقت پر نہیں ہوئی، اس لیے آنے والی کلاسز منسوخ کر دی گئیں۔ جاری رکھنے کے لیے ادائیگی کریں یا سپورٹ سے رابطہ کریں۔',
    },
  },
  'booking.past_due.ustad': {
    channels: IN_APP,
    en: {
      title: 'Renewal not paid',
      body: 'A monthly renewal was not paid, so its upcoming classes were released from your calendar.',
    },
    ur: {
      title: 'تجدید کی ادائیگی نہیں ہوئی',
      body: 'ایک ماہانہ تجدید کی ادائیگی نہیں ہوئی، اس لیے اس کی آنے والی کلاسز آپ کے کیلنڈر سے ہٹا دی گئیں۔',
    },
  },
  'invoice.created': {
    channels: IN_APP,
    en: {
      title: 'New invoice',
      body: 'An invoice of {totalMinor} is ready. Please pay by {dueAt}.',
    },
    ur: {
      title: 'نئی انوائس',
      body: '{totalMinor} کی انوائس تیار ہے۔ براہِ کرم {dueAt} تک ادائیگی کریں۔',
    },
  },
  'payment.submitted.payer': {
    channels: IN_APP,
    en: {
      title: 'Payment proof received',
      body: 'We received your payment proof. Our finance team will verify it shortly.',
    },
    ur: {
      title: 'ادائیگی کا ثبوت موصول',
      body: 'ہمیں آپ کی ادائیگی کا ثبوت موصول ہو گیا ہے۔ ہماری فنانس ٹیم جلد اس کی تصدیق کرے گی۔',
    },
  },
  'payment.submitted.staff': {
    channels: EMAIL,
    en: {
      title: 'Payment to verify',
      body: 'A new payment proof is waiting for verification.',
    },
    ur: {
      title: 'تصدیق کے لیے ادائیگی',
      body: 'ادائیگی کا ایک نیا ثبوت تصدیق کا منتظر ہے۔',
    },
  },
  'payment.verified': {
    channels: URGENT,
    en: {
      title: 'Payment verified',
      body: 'Your payment has been verified. Thank you.',
    },
    ur: {
      title: 'ادائیگی کی تصدیق ہو گئی',
      body: 'آپ کی ادائیگی کی تصدیق ہو گئی ہے۔ شکریہ۔',
    },
  },
  'payment.rejected': {
    channels: URGENT,
    en: {
      title: 'Payment not verified',
      body: 'We could not verify your payment. Reason: {reason}. Please check the details and submit again.',
    },
    ur: {
      title: 'ادائیگی کی تصدیق نہیں ہو سکی',
      body: 'ہم آپ کی ادائیگی کی تصدیق نہیں کر سکے۔ وجہ: {reason}۔ براہِ کرم تفصیلات دیکھ کر دوبارہ جمع کرائیں۔',
    },
  },
  'refund.paid': {
    channels: EMAIL,
    en: {
      title: 'Refund sent',
      body: 'A refund of {amountMinor} has been sent to you.',
    },
    ur: {
      title: 'رقم واپس بھیج دی گئی',
      body: '{amountMinor} کی رقم آپ کو واپس بھیج دی گئی ہے۔',
    },
  },
  'payout.requested.staff': {
    channels: EMAIL,
    en: {
      title: 'Withdrawal request',
      body: '{teacherName} requested a withdrawal of {amountMinor}.',
    },
    ur: {
      title: 'رقم نکلوانے کی درخواست',
      body: '{teacherName} نے {amountMinor} نکلوانے کی درخواست کی ہے۔',
    },
  },
  'payout.paid': {
    channels: EMAIL,
    en: {
      title: 'Payout sent',
      body: 'Your withdrawal of {amountMinor} has been paid.',
    },
    ur: {
      title: 'رقم ادا کر دی گئی',
      body: 'آپ کی {amountMinor} کی رقم ادا کر دی گئی ہے۔',
    },
  },
  'payout.rejected': {
    channels: EMAIL,
    en: {
      title: 'Withdrawal not approved',
      body: 'Your withdrawal request was not approved. Reason: {reason}.',
    },
    ur: {
      title: 'رقم نکلوانے کی درخواست منظور نہیں ہوئی',
      body: 'آپ کی رقم نکلوانے کی درخواست منظور نہیں ہوئی۔ وجہ: {reason}۔',
    },
  },
  'session.completed.ustad': {
    channels: IN_APP,
    en: {
      title: 'Record the assessment',
      body: 'Your class with {studentName} is complete. Please record the lesson assessment.',
    },
    ur: {
      title: 'سبق کا جائزہ درج کریں',
      body: '{studentName} کے ساتھ آپ کی کلاس مکمل ہو گئی ہے۔ براہِ کرم سبق کا جائزہ درج کریں۔',
    },
  },
  'session.missed.learner': {
    channels: EMAIL,
    en: {
      title: 'Class on {startsAt} did not take place',
      body: '{status:missedLearner}',
    },
    ur: {
      title: '{startsAt} کی کلاس نہیں ہو سکی',
      body: '{status:missedLearner}',
    },
  },
  'session.missed.ustad': {
    channels: EMAIL,
    en: {
      title: 'Class on {startsAt} did not take place',
      body: '{status:missedUstad}',
    },
    ur: {
      title: '{startsAt} کی کلاس نہیں ہو سکی',
      body: '{status:missedUstad}',
    },
  },
  'session.rescheduled': {
    channels: EMAIL,
    en: {
      title: 'Class rescheduled',
      body: 'A class has moved to {startsAt}.',
    },
    ur: {
      title: 'کلاس کا وقت تبدیل',
      body: 'ایک کلاس کا وقت تبدیل ہو کر {startsAt} ہو گیا ہے۔',
    },
  },
  'session.cancelled': {
    channels: IN_APP,
    en: {
      title: 'Class cancelled',
      body: 'The class on {startsAt} was cancelled. Reason: {reason}.',
    },
    ur: {
      title: 'کلاس منسوخ',
      body: '{startsAt} کی کلاس منسوخ کر دی گئی ہے۔ وجہ: {reason}۔',
    },
  },
  'reschedule.requested': {
    channels: EMAIL,
    en: {
      title: 'New class time proposed',
      body: 'A new time has been proposed for your class. Please accept or decline it.',
    },
    ur: {
      title: 'کلاس کا نیا وقت تجویز کیا گیا',
      body: 'آپ کی کلاس کے لیے نیا وقت تجویز کیا گیا ہے۔ براہِ کرم اسے قبول یا مسترد کریں۔',
    },
  },
  'cancellation.requested.staff': {
    channels: EMAIL,
    en: {
      title: 'Cancellation request',
      body: 'A booking cancellation request needs a decision.',
    },
    ur: {
      title: 'منسوخی کی درخواست',
      body: 'بکنگ کی منسوخی کی ایک درخواست فیصلے کی منتظر ہے۔',
    },
  },
  'cancellation.requested.requester': {
    channels: IN_APP,
    en: {
      title: 'Cancellation requested',
      body: 'We received your cancellation request and will review it.',
    },
    ur: {
      title: 'منسوخی کی درخواست موصول',
      body: 'ہمیں آپ کی منسوخی کی درخواست موصول ہو گئی ہے، ہم اس کا جائزہ لیں گے۔',
    },
  },
  'cancellation.approved': {
    channels: EMAIL,
    en: {
      title: 'Cancellation approved',
      body: 'Your cancellation request was approved. Refund: {refundMinor}.',
    },
    ur: {
      title: 'منسوخی منظور',
      body: 'آپ کی منسوخی کی درخواست منظور ہو گئی ہے۔ واپسی کی رقم: {refundMinor}۔',
    },
  },
  'cancellation.rejected': {
    channels: EMAIL,
    en: {
      title: 'Cancellation not approved',
      body: 'Your cancellation request was not approved. Please see the booking for details.',
    },
    ur: {
      title: 'منسوخی منظور نہیں ہوئی',
      body: 'آپ کی منسوخی کی درخواست منظور نہیں ہوئی۔ تفصیل کے لیے بکنگ دیکھیں۔',
    },
  },
  'assessment.submitted': {
    channels: EMAIL,
    en: {
      title: 'Lesson assessment ready',
      body: '{teacherName} recorded the assessment for the class of {studentName}.',
    },
    ur: {
      title: 'سبق کا جائزہ تیار ہے',
      body: '{teacherName} نے {studentName} کی کلاس کا جائزہ درج کر دیا ہے۔',
    },
  },
  'certificate.issued': {
    channels: EMAIL,
    en: {
      title: 'Certificate issued',
      body: 'Congratulations! A certificate has been issued to {studentName}.',
    },
    ur: {
      title: 'سرٹیفکیٹ جاری ہو گیا',
      body: 'مبارک ہو! {studentName} کو سرٹیفکیٹ جاری کر دیا گیا ہے۔',
    },
  },
  'ticket.created.staff': {
    channels: EMAIL,
    en: {
      title: 'New support ticket {ticketNumber}',
      body: '{category:ticketCategory}: {subject}',
    },
    ur: {
      title: 'نیا سپورٹ ٹکٹ {ticketNumber}',
      body: '{category:ticketCategory}: {subject}',
    },
  },
  'ticket.created.requester': {
    channels: IN_APP,
    en: {
      title: 'Ticket {ticketNumber} opened',
      body: 'We received your message and will reply soon.',
    },
    ur: {
      title: 'ٹکٹ {ticketNumber} کھول دیا گیا',
      body: 'ہمیں آپ کا پیغام موصول ہو گیا ہے، ہم جلد جواب دیں گے۔',
    },
  },
  'ticket.replied.requester': {
    channels: EMAIL,
    en: {
      title: 'Reply on ticket {ticketNumber}',
      body: 'Our support team replied to your ticket.',
    },
    ur: {
      title: 'ٹکٹ {ticketNumber} پر جواب',
      body: 'ہماری سپورٹ ٹیم نے آپ کے ٹکٹ کا جواب دیا ہے۔',
    },
  },
  'ticket.replied.staff': {
    channels: IN_APP,
    en: {
      title: 'New reply on {ticketNumber}',
      body: '{subject}',
    },
    ur: {
      title: 'ٹکٹ {ticketNumber} پر نیا جواب',
      body: '{subject}',
    },
  },
  'class.reminder': {
    channels: URGENT,
    en: {
      title: 'Class at {startsAt}',
      body: 'Your class starts in {minutes:duration}. Join from your dashboard a few minutes early.',
    },
    ur: {
      title: '{startsAt} پر کلاس',
      body: 'آپ کی کلاس {minutes:duration} میں شروع ہو گی۔ ڈیش بورڈ سے چند منٹ پہلے شامل ہو جائیں۔',
    },
  },
} as const satisfies Record<string, TemplateDefinition>;

export type TemplateKey = keyof typeof TEMPLATES;

export function isTemplateKey(value: string): value is TemplateKey {
  return Object.hasOwn(TEMPLATES, value);
}

import type { NotificationChannel } from '../../../generated/prisma/enums.js';
import { ACCOUNT_TEMPLATES } from './templates-accounts.js';
import { TEACHER_LIFECYCLE_TEMPLATES } from './templates-teachers.js';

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
  ...TEACHER_LIFECYCLE_TEMPLATES,
  ...ACCOUNT_TEMPLATES,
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
      body: 'Your interview is scheduled for {scheduledAt}. It takes place in Quran Class: open it with the button below; the room opens 15 minutes before. Please test your microphone and camera beforehand.',
    },
    ur: {
      title: 'انٹرویو طے ہو گیا',
      body: 'آپ کا انٹرویو {scheduledAt} کو طے ہے۔ یہ قرآن کلاس میں ہو گا: نیچے دیے گئے بٹن سے کھولیں، کمرہ 15 منٹ پہلے کھل جائے گا۔ براہِ کرم پہلے سے اپنا مائیک اور کیمرہ چیک کر لیں۔',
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
  'booking.renewal_stopped.learner': {
    channels: EMAIL,
    en: {
      title: 'Monthly classes will not renew',
      body: 'Your monthly classes with {teacherName} cannot renew. {reason:renewalStopLearner} The classes already booked continue as planned. To keep learning, agree new weekly times with your Ustad or book again.',
    },
    ur: {
      title: 'ماہانہ کلاسز کی تجدید نہیں ہو گی',
      body: '{teacherName} کے ساتھ آپ کی ماہانہ کلاسز کی تجدید نہیں ہو سکتی۔ {reason:renewalStopLearner} پہلے سے طے شدہ کلاسز معمول کے مطابق ہوں گی۔ سیکھنا جاری رکھنے کے لیے اپنے استاد کے ساتھ نئے ہفتہ وار اوقات طے کریں یا دوبارہ بکنگ کریں۔',
    },
  },
  'booking.renewal_stopped.ustad': {
    channels: EMAIL,
    en: {
      title: 'Monthly classes will not renew',
      body: 'Monthly classes with {studentName} cannot renew. {reason:renewalStopUstad} The classes already booked continue as planned.',
    },
    ur: {
      title: 'ماہانہ کلاسز کی تجدید نہیں ہو گی',
      body: '{studentName} کے ساتھ ماہانہ کلاسز کی تجدید نہیں ہو سکتی۔ {reason:renewalStopUstad} پہلے سے طے شدہ کلاسز معمول کے مطابق ہوں گی۔',
    },
  },
  'booking.schedule_change_requested': {
    channels: EMAIL,
    en: {
      title: 'New weekly class times proposed',
      body: '{requesterName} proposed new weekly class times. Review the proposal and accept or decline it.',
    },
    ur: {
      title: 'نئے ہفتہ وار کلاس اوقات کی تجویز',
      body: '{requesterName} نے نئے ہفتہ وار کلاس اوقات تجویز کیے ہیں۔ تجویز دیکھیں اور قبول یا مسترد کریں۔',
    },
  },
  'booking.schedule_change_accepted': {
    channels: EMAIL,
    en: {
      title: 'Weekly class times changed',
      body: 'The new weekly class times are agreed. {movedCount} upcoming classes moved; the first one at the new times is on {firstStartsAt}.',
    },
    ur: {
      title: 'ہفتہ وار کلاس اوقات تبدیل',
      body: 'نئے ہفتہ وار کلاس اوقات طے ہو گئے ہیں۔ {movedCount} آنے والی کلاسز منتقل ہو گئیں؛ نئے اوقات میں پہلی کلاس {firstStartsAt} کو ہے۔',
    },
  },
  'booking.schedule_change_declined': {
    channels: EMAIL,
    en: {
      title: 'New weekly times declined',
      body: 'Your proposed weekly class times were declined. Your classes stay at their current times. Reason: {reason}',
    },
    ur: {
      title: 'نئے ہفتہ وار اوقات مسترد',
      body: 'آپ کے تجویز کردہ ہفتہ وار کلاس اوقات مسترد کر دیے گئے۔ آپ کی کلاسز موجودہ اوقات پر رہیں گی۔ وجہ: {reason}',
    },
  },
  'learner.time_off_added.ustad': {
    channels: EMAIL,
    en: {
      title: 'Student time off',
      body: '{studentName} will be away from {startsOn} to {endsOn}. {conflicts} booked classes fall in these days: please agree new times for them.',
    },
    ur: {
      title: 'طالب علم کی چھٹی',
      body: '{studentName} {startsOn} سے {endsOn} تک غیر حاضر ہوں گے۔ ان دنوں میں {conflicts} طے شدہ کلاسز آتی ہیں: براہِ کرم ان کے لیے نئے اوقات طے کریں۔',
    },
  },
  'availability.sessions_conflict.learner': {
    channels: EMAIL,
    en: {
      title: 'A class needs a new time',
      body: 'Your class on {startsAt} falls during {source:conflictSource}. Your Ustad will propose a new time; you can also ask to move or cancel it yourself.',
    },
    ur: {
      title: 'ایک کلاس کے لیے نیا وقت درکار ہے',
      body: '{startsAt} کی آپ کی کلاس {source:conflictSource} میں آتی ہے۔ آپ کے استاد نیا وقت تجویز کریں گے؛ آپ خود بھی اسے منتقل یا منسوخ کرنے کی درخواست کر سکتے ہیں۔',
    },
  },
  'availability.sessions_conflict.ustad': {
    channels: EMAIL,
    en: {
      title: 'Classes need new times',
      body: '{count} of your booked classes fall during {source:conflictSourceUstad}. Propose a new time for each, or they may count as missed.',
    },
    ur: {
      title: 'کلاسز کے لیے نئے اوقات درکار ہیں',
      body: 'آپ کی {count} طے شدہ کلاسز {source:conflictSourceUstad} میں آتی ہیں۔ ہر ایک کے لیے نیا وقت تجویز کریں، ورنہ انہیں غیر حاضری شمار کیا جا سکتا ہے۔',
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
  'payout.approved': {
    channels: EMAIL,
    en: {
      title: 'Withdrawal approved',
      body: 'Your withdrawal of {amountMinor} was approved and will be paid with this settlement cycle.',
    },
    ur: {
      title: 'رقم نکلوانے کی درخواست منظور ہو گئی',
      body: 'آپ کی {amountMinor} نکلوانے کی درخواست منظور ہو گئی ہے۔ ادائیگی اسی ادائیگی کے دور میں کی جائے گی۔',
    },
  },
  'earning.credited': {
    channels: EMAIL,
    en: {
      title: 'Earnings credited',
      body: '{amountMinor} was added to your earnings. See your earnings page for details.',
    },
    ur: {
      title: 'آمدنی میں اضافہ',
      body: 'آپ کی آمدنی میں {amountMinor} شامل کر دیے گئے ہیں۔ تفصیل کے لیے آمدنی کا صفحہ دیکھیں۔',
    },
  },
  'earning.deducted': {
    channels: EMAIL,
    en: {
      title: 'Earnings deducted',
      body: '{amountMinor} was deducted from your earnings. See your earnings page for details.',
    },
    ur: {
      title: 'آمدنی میں کٹوتی',
      body: 'آپ کی آمدنی سے {amountMinor} منہا کر دیے گئے ہیں۔ تفصیل کے لیے آمدنی کا صفحہ دیکھیں۔',
    },
  },
  'payment.paid_after_release.staff': {
    channels: EMAIL,
    en: {
      title: 'Payment for a released booking',
      body: 'Invoice {invoiceNumber} was paid ({amountMinor}) after its booking was released or cancelled. Refund it or return it as class credit.',
    },
    ur: {
      title: 'ختم شدہ بکنگ کی ادائیگی',
      body: 'انوائس {invoiceNumber} کی ادائیگی ({amountMinor}) بکنگ ختم یا منسوخ ہونے کے بعد موصول ہوئی ہے۔ رقم واپس کریں یا کلاس کریڈٹ کے طور پر دیں۔',
    },
  },
  'payment.paid_after_release.payer': {
    channels: EMAIL,
    en: {
      title: 'Your payment arrived after the booking ended',
      body: 'We received your payment for invoice {invoiceNumber}, but the booking had already been released. Our team will refund it or return it to you as class credit.',
    },
    ur: {
      title: 'آپ کی ادائیگی بکنگ ختم ہونے کے بعد موصول ہوئی',
      body: 'ہمیں انوائس {invoiceNumber} کی ادائیگی موصول ہو گئی ہے، لیکن بکنگ پہلے ہی ختم ہو چکی تھی۔ ہماری ٹیم یہ رقم آپ کو واپس کرے گی یا کلاس کریڈٹ کے طور پر دے گی۔',
    },
  },
  'payment.verification_overdue.staff': {
    channels: URGENT,
    en: {
      title: 'Payment waiting too long',
      body: 'A payment of {amountMinor} for invoice {invoiceNumber} has waited longer than the verification time. Please verify it before the first class.',
    },
    ur: {
      title: 'ادائیگی کی تصدیق میں تاخیر',
      body: 'انوائس {invoiceNumber} کی {amountMinor} کی ادائیگی مقررہ وقت سے زیادہ دیر سے تصدیق کی منتظر ہے۔ براہِ کرم پہلی کلاس سے پہلے اس کی تصدیق کریں۔',
    },
  },
  'credit.issued': {
    channels: EMAIL,
    en: {
      title: 'Class credit added',
      body: '{amountMinor} of class credit was added to your account. You can use it to pay your next invoice.',
    },
    ur: {
      title: 'کلاس کریڈٹ شامل کر دیا گیا',
      body: 'آپ کے اکاؤنٹ میں {amountMinor} کا کلاس کریڈٹ شامل کر دیا گیا ہے۔ آپ اسے اپنی اگلی انوائس کی ادائیگی میں استعمال کر سکتے ہیں۔',
    },
  },
  'adjustment.requested.staff': {
    channels: EMAIL,
    en: {
      title: 'Ledger adjustment waiting for approval',
      body: 'A ledger adjustment of {amountMinor} needs approval by a second staff member.',
    },
    ur: {
      title: 'لیجر ایڈجسٹمنٹ منظوری کی منتظر',
      body: '{amountMinor} کی لیجر ایڈجسٹمنٹ کو عملے کے کسی دوسرے رکن کی منظوری درکار ہے۔',
    },
  },
  'adjustment.approved.requester': {
    channels: IN_APP,
    en: {
      title: 'Adjustment approved',
      body: 'Your ledger adjustment of {amountMinor} was approved and posted.',
    },
    ur: {
      title: 'ایڈجسٹمنٹ منظور ہو گئی',
      body: 'آپ کی {amountMinor} کی لیجر ایڈجسٹمنٹ منظور ہو کر درج کر دی گئی ہے۔',
    },
  },
  'adjustment.rejected.requester': {
    channels: IN_APP,
    en: {
      title: 'Adjustment rejected',
      body: 'Your ledger adjustment of {amountMinor} was rejected.',
    },
    ur: {
      title: 'ایڈجسٹمنٹ مسترد کر دی گئی',
      body: 'آپ کی {amountMinor} کی لیجر ایڈجسٹمنٹ مسترد کر دی گئی ہے۔',
    },
  },
  'payment.dispute_opened': {
    channels: EMAIL,
    en: {
      title: 'Payment under review',
      body: 'A payment on invoice {invoiceNumber} is under review. We will contact you if we need anything.',
    },
    ur: {
      title: 'ادائیگی زیرِ جائزہ',
      body: 'انوائس {invoiceNumber} کی ادائیگی کا جائزہ لیا جا رہا ہے۔ اگر ہمیں کسی چیز کی ضرورت ہوئی تو ہم آپ سے رابطہ کریں گے۔',
    },
  },
  'payment.dispute_resolved': {
    channels: EMAIL,
    en: {
      title: 'Payment review closed',
      body: 'The review of your payment on invoice {invoiceNumber} is closed.',
    },
    ur: {
      title: 'ادائیگی کا جائزہ مکمل',
      body: 'انوائس {invoiceNumber} کی ادائیگی کا جائزہ مکمل ہو گیا ہے۔',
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
  'session.missed.staff': {
    channels: IN_APP,
    en: {
      title: 'Class needs a decision: {teacherName} with {studentName}',
      body: '{status:missedStaff} The class was on {startsAt}.',
    },
    ur: {
      title: 'کلاس پر فیصلہ درکار: {teacherName} اور {studentName}',
      body: '{status:missedStaff} کلاس {startsAt} کو تھی۔',
    },
  },
  'session.late.learner': {
    channels: URGENT,
    en: {
      title: 'Your Ustad is waiting in the classroom',
      body: '{teacherName} is in the classroom for the class that started {minutesLate} minutes ago. Join now to keep your class.',
    },
    ur: {
      title: 'آپ کے استاد کلاس روم میں انتظار کر رہے ہیں',
      body: '{teacherName} اس کلاس کے لیے کلاس روم میں موجود ہیں جو {minutesLate} منٹ پہلے شروع ہوئی۔ اپنی کلاس کے لیے ابھی شامل ہوں۔',
    },
  },
  'session.late.ustad': {
    channels: URGENT,
    en: {
      title: 'Your student is waiting in the classroom',
      body: '{studentName} is waiting for the class that started {minutesLate} minutes ago. Please join now.',
    },
    ur: {
      title: 'آپ کے طالب علم کلاس روم میں انتظار کر رہے ہیں',
      body: '{studentName} اس کلاس کا انتظار کر رہے ہیں جو {minutesLate} منٹ پہلے شروع ہوئی۔ براہِ کرم ابھی شامل ہوں۔',
    },
  },
  'session.late.staff': {
    channels: IN_APP,
    en: {
      title: 'Ustad late: {teacherName}',
      body: '{teacherName} has not joined the class with {studentName} that started {minutesLate} minutes ago.',
    },
    ur: {
      title: 'استاد تاخیر سے: {teacherName}',
      body: '{teacherName} {studentName} کے ساتھ اس کلاس میں شامل نہیں ہوئے جو {minutesLate} منٹ پہلے شروع ہوئی۔',
    },
  },
  'session.disputed.party': {
    channels: EMAIL,
    en: {
      title: 'A class outcome is being reviewed',
      body: 'The class on {startsAt} was marked "{previousStatus:disputedStatus}". The other side asked us to review it; our team will decide and let you know.',
    },
    ur: {
      title: 'ایک کلاس کے نتیجے کا جائزہ لیا جا رہا ہے',
      body: '{startsAt} کی کلاس "{previousStatus:disputedStatus}" درج ہوئی تھی۔ دوسرے فریق نے جائزے کی درخواست کی ہے؛ ہماری ٹیم فیصلہ کر کے آپ کو بتائے گی۔',
    },
  },
  'session.disputed.staff': {
    channels: IN_APP,
    en: {
      title: 'Class outcome disputed: {teacherName} with {studentName}',
      body: 'The class on {startsAt} was marked "{previousStatus:disputedStatus}" and has been disputed. Review it and decide the outcome.',
    },
    ur: {
      title: 'کلاس کے نتیجے پر اعتراض: {teacherName} اور {studentName}',
      body: '{startsAt} کی کلاس "{previousStatus:disputedStatus}" درج ہوئی تھی اور اس پر اعتراض کیا گیا ہے۔ جائزہ لے کر نتیجہ طے کریں۔',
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
  'hifz_exam.scheduled.learner': {
    channels: EMAIL,
    en: {
      title: 'Hifz exam scheduled',
      body: 'The Hifz exam of {studentName} is scheduled for {scheduledAt}.',
    },
    ur: {
      title: 'حفظ کا امتحان طے ہو گیا',
      body: '{studentName} کا حفظ کا امتحان {scheduledAt} کو طے ہے۔',
    },
  },
  'hifz_exam.scheduled.examiner': {
    channels: EMAIL,
    en: {
      title: 'You are examining a Hifz exam',
      body: 'You are the examiner for the Hifz exam of {studentName} on {scheduledAt}.',
    },
    ur: {
      title: 'حفظ کا امتحان: آپ ممتحن ہیں',
      body: '{scheduledAt} کو {studentName} کے حفظ کے امتحان میں آپ ممتحن ہیں۔',
    },
  },
  'hifz_exam.passed': {
    channels: EMAIL,
    en: {
      title: 'Hifz exam passed',
      body: 'Congratulations! {studentName} passed the Hifz exam.',
    },
    ur: {
      title: 'حفظ کا امتحان کامیاب',
      body: 'مبارک ہو! {studentName} نے حفظ کا امتحان پاس کر لیا ہے۔',
    },
  },
  'hifz_exam.failed': {
    channels: EMAIL,
    en: {
      title: 'Hifz exam result',
      body: '{studentName} did not pass the Hifz exam this time. The Ustad will plan revision before the next attempt.',
    },
    ur: {
      title: 'حفظ کے امتحان کا نتیجہ',
      body: '{studentName} اس بار حفظ کا امتحان پاس نہیں کر سکے۔ اگلی کوشش سے پہلے استاد دہرائی کا منصوبہ بنائیں گے۔',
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
  'contact.received.staff': {
    channels: EMAIL,
    en: {
      title: 'Website message {number}',
      body: '{name} wrote from the Contact page: {topic:contactTopic}.',
    },
    ur: {
      title: 'ویب سائٹ پیغام {number}',
      body: '{name} نے رابطہ صفحے سے لکھا: {topic:contactTopic}۔',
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
  'file.infected.uploader': {
    channels: EMAIL,
    en: {
      title: 'Your file could not be accepted',
      body: 'Our security check flagged a file you uploaded ({fileName}), so it was removed. Please upload a clean copy, for example a fresh screenshot or scan.',
    },
    ur: {
      title: 'آپ کی فائل قبول نہیں ہو سکی',
      body: 'سیکیورٹی جانچ میں آپ کی اپ لوڈ کی گئی فائل ({fileName}) میں خرابی پائی گئی، اس لیے اسے ہٹا دیا گیا۔ براہِ کرم صاف نسخہ دوبارہ اپ لوڈ کریں، مثلاً نیا اسکرین شاٹ یا اسکین۔',
    },
  },
  'security.alert.staff': {
    channels: EMAIL,
    en: {
      title: 'Security alert: {rule:securityRule}',
      body: '{count} matching events in the last {windowMinutes:duration}. Review them in the security log.',
    },
    ur: {
      title: 'سیکیورٹی الرٹ: {rule:securityRule}',
      body: 'گزشتہ {windowMinutes:duration} میں {count} متعلقہ واقعات۔ سیکیورٹی لاگ میں ان کا جائزہ لیں۔',
    },
  },
} as const satisfies Record<string, TemplateDefinition>;

export type TemplateKey = keyof typeof TEMPLATES;

export function isTemplateKey(value: string): value is TemplateKey {
  return Object.hasOwn(TEMPLATES, value);
}

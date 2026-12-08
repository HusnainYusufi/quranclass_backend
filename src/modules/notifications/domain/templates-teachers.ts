import type { NotificationChannel } from '../../../generated/prisma/enums.js';
import type { TemplateDefinition } from './templates.js';

/**
 * Ustad lifecycle templates (PRD §6, §17, §19, §20): application outcomes,
 * interviews, suspension, rank and change requests. Merged into TEMPLATES.
 *
 * NOTE: the Urdu copy is a first pass and needs review by a native speaker
 * before launch (tone, Quran-teaching terms, honorifics).
 */

const IN_APP: readonly NotificationChannel[] = ['IN_APP'];
const EMAIL: readonly NotificationChannel[] = ['IN_APP', 'EMAIL'];
/** Classes are affected at once: tell families by every channel they allow. */
const URGENT: readonly NotificationChannel[] = ['IN_APP', 'EMAIL', 'SMS'];

export const TEACHER_LIFECYCLE_TEMPLATES = {
  'interview.scheduled.applicant.external': {
    channels: EMAIL,
    en: {
      title: 'Interview scheduled',
      body: 'Your interview is scheduled for {scheduledAt} ({minutes:duration}). Join with this meeting link: {meetingUrl}',
    },
    ur: {
      title: 'انٹرویو طے ہو گیا',
      body: 'آپ کا انٹرویو {scheduledAt} کو طے ہے ({minutes:duration})۔ اس میٹنگ لنک سے شامل ہوں: {meetingUrl}',
    },
  },
  'interview.scheduled.applicant.in_person': {
    channels: EMAIL,
    en: {
      title: 'Interview scheduled',
      body: 'Your interview is scheduled for {scheduledAt} ({minutes:duration}) at: {location}. Please bring your original certificates and CNIC.',
    },
    ur: {
      title: 'انٹرویو طے ہو گیا',
      body: 'آپ کا انٹرویو {scheduledAt} کو ({minutes:duration}) اس جگہ طے ہے: {location}۔ براہِ کرم اپنی اصل اسناد اور شناختی کارڈ ساتھ لائیں۔',
    },
  },
  'interview.cancelled.applicant': {
    channels: EMAIL,
    en: {
      title: 'Interview cancelled',
      body: 'Your interview on {scheduledAt} was cancelled. Reason: {reason}. We will contact you with a new time.',
    },
    ur: {
      title: 'انٹرویو منسوخ ہو گیا',
      body: '{scheduledAt} کا آپ کا انٹرویو منسوخ کر دیا گیا۔ وجہ: {reason}۔ ہم نئے وقت کے لیے آپ سے رابطہ کریں گے۔',
    },
  },
  'interview.missed.applicant': {
    channels: EMAIL,
    en: {
      title: 'We missed you at your interview',
      body: 'You did not join your interview on {scheduledAt}. Our team will review your application and contact you about the next step.',
    },
    ur: {
      title: 'آپ انٹرویو میں شامل نہیں ہوئے',
      body: 'آپ {scheduledAt} کے انٹرویو میں شامل نہیں ہوئے۔ ہماری ٹیم آپ کی درخواست کا جائزہ لے کر اگلے مرحلے کے بارے میں آپ سے رابطہ کرے گی۔',
    },
  },
  'interview.cancelled.interviewer': {
    channels: EMAIL,
    en: {
      title: 'Interview cancelled',
      body: 'The interview with {applicantName} on {scheduledAt} was cancelled.',
    },
    ur: {
      title: 'انٹرویو منسوخ ہو گیا',
      body: '{scheduledAt} کو {applicantName} کے ساتھ انٹرویو منسوخ کر دیا گیا۔',
    },
  },
  'teacher_application.documents_requested': {
    channels: EMAIL,
    en: {
      title: 'More documents needed',
      body: 'Please add to your Ustad application: {note}',
    },
    ur: {
      title: 'مزید دستاویزات درکار ہیں',
      body: 'براہِ کرم اپنی استاد درخواست میں یہ شامل کریں: {note}',
    },
  },
  'teacher_application.rejected': {
    channels: EMAIL,
    en: {
      title: 'Your Ustad application',
      body: 'Thank you for applying. We cannot approve your application this time. Reason: {reason}. You may apply again from {reapplyAt}.',
    },
    ur: {
      title: 'آپ کی استاد درخواست',
      body: 'درخواست دینے کا شکریہ۔ اس مرتبہ ہم آپ کی درخواست منظور نہیں کر سکتے۔ وجہ: {reason}۔ آپ {reapplyAt} سے دوبارہ درخواست دے سکتے ہیں۔',
    },
  },
  'teacher.suspended': {
    channels: EMAIL,
    en: {
      title: 'Your Ustad account is suspended',
      body: 'Your profile is hidden and your classes are paused while we review your account. Reason: {reason}. Contact support if you have questions.',
    },
    ur: {
      title: 'آپ کا استاد اکاؤنٹ معطل ہے',
      body: 'جائزے کے دوران آپ کا پروفائل چھپا دیا گیا ہے اور کلاسیں روک دی گئی ہیں۔ وجہ: {reason}۔ سوالات کے لیے سپورٹ سے رابطہ کریں۔',
    },
  },
  'teacher.suspended.safeguarding': {
    channels: EMAIL,
    en: {
      title: 'Your Ustad account is suspended',
      body: 'Your account is suspended while our team reviews a concern. Your profile is hidden and your classes are paused. Our team will contact you.',
    },
    ur: {
      title: 'آپ کا استاد اکاؤنٹ معطل ہے',
      body: 'ایک معاملے کے جائزے کے دوران آپ کا اکاؤنٹ معطل ہے۔ آپ کا پروفائل چھپا دیا گیا ہے اور کلاسیں روک دی گئی ہیں۔ ہماری ٹیم آپ سے رابطہ کرے گی۔',
    },
  },
  'teacher.deactivated': {
    channels: EMAIL,
    en: {
      title: 'Your Ustad account is closed',
      body: 'Your Ustad account has been deactivated. Reason: {reason}. Earnings already due to you will still be paid.',
    },
    ur: {
      title: 'آپ کا استاد اکاؤنٹ بند کر دیا گیا',
      body: 'آپ کا استاد اکاؤنٹ غیر فعال کر دیا گیا ہے۔ وجہ: {reason}۔ آپ کی واجب الادا آمدنی پھر بھی ادا کی جائے گی۔',
    },
  },
  'teacher.reinstated': {
    channels: EMAIL,
    en: {
      title: 'Your Ustad account is active again',
      body: 'Your profile is visible again and families can book you. Classes cancelled during the suspension are not restored; families may book again.',
    },
    ur: {
      title: 'آپ کا استاد اکاؤنٹ دوبارہ فعال ہے',
      body: 'آپ کا پروفائل دوبارہ نظر آ رہا ہے اور خاندان آپ کو بک کر سکتے ہیں۔ معطلی کے دوران منسوخ ہونے والی کلاسیں بحال نہیں ہوتیں، خاندان دوبارہ بک کر سکتے ہیں۔',
    },
  },
  'teacher.classes_withdrawn': {
    channels: URGENT,
    en: {
      title: 'Classes with {teacherName} are cancelled',
      body: '{teacherName} is not available, so their upcoming classes with you are cancelled. Our team will contact you about a replacement Ustad or a refund.',
    },
    ur: {
      title: '{teacherName} کے ساتھ کلاسیں منسوخ',
      body: '{teacherName} دستیاب نہیں ہیں، اس لیے آپ کے ساتھ ان کی آنے والی کلاسیں منسوخ کر دی گئی ہیں۔ ہماری ٹیم متبادل استاد یا رقم کی واپسی کے لیے آپ سے رابطہ کرے گی۔',
    },
  },
  'teacher.rank_changed': {
    channels: EMAIL,
    en: {
      title: 'Your rank was updated',
      body: 'After a quality review your rank is now {rank:teacherRank}. Existing bookings keep their price.',
    },
    ur: {
      title: 'آپ کا درجہ اپ ڈیٹ ہو گیا',
      body: 'معیار کے جائزے کے بعد آپ کا درجہ اب {rank:teacherRank} ہے۔ موجودہ بکنگز کی فیس وہی رہے گی۔',
    },
  },
  'teacher.change_requested.staff': {
    channels: IN_APP,
    en: {
      title: 'Ustad change request',
      body: '{teacherName} asked to change {kind:changeKind}. Review and approve or reject it.',
    },
    ur: {
      title: 'استاد کی تبدیلی کی درخواست',
      body: '{teacherName} نے {kind:changeKind} تبدیل کرنے کی درخواست کی ہے۔ جائزہ لے کر منظور یا مسترد کریں۔',
    },
  },
  'teacher.change_approved': {
    channels: EMAIL,
    en: {
      title: 'Your change was approved',
      body: 'Your request to change {kind:changeKind} was approved and your profile is updated.',
    },
    ur: {
      title: 'آپ کی تبدیلی منظور ہو گئی',
      body: '{kind:changeKind} تبدیل کرنے کی آپ کی درخواست منظور ہو گئی اور آپ کا پروفائل اپ ڈیٹ ہو گیا ہے۔',
    },
  },
  'teacher.change_rejected': {
    channels: EMAIL,
    en: {
      title: 'Your change was not approved',
      body: 'Your request to change {kind:changeKind} was not approved. Reason: {reason}',
    },
    ur: {
      title: 'آپ کی تبدیلی منظور نہیں ہوئی',
      body: '{kind:changeKind} تبدیل کرنے کی آپ کی درخواست منظور نہیں ہوئی۔ وجہ: {reason}',
    },
  },
} as const satisfies Record<string, TemplateDefinition>;

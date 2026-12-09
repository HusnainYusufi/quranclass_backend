/**
 * Localized values for `{key:label}` placeholders.
 * NOTE: the Urdu copy needs native-speaker review before launch.
 */

type Locale = 'en' | 'ur';
type LabelTable = Readonly<Record<string, Readonly<Record<Locale, string>>>>;

const MISSED_DEFAULT = {
  en: 'The class did not take place as planned.',
  ur: 'کلاس طے شدہ طریقے سے نہیں ہو سکی۔',
};

export const LABELS = {
  missedLearner: {
    STUDENT_NO_SHOW: {
      en: 'The student did not join this class.',
      ur: 'طالب علم اس کلاس میں شامل نہیں ہوئے۔',
    },
    USTAD_NO_SHOW: {
      en: 'The Ustad did not join this class. A replacement class will be arranged with you.',
      ur: 'استاد صاحب اس کلاس میں شامل نہیں ہو سکے۔ آپ کے ساتھ متبادل کلاس طے کی جائے گی۔',
    },
    BOTH_ABSENT: {
      en: 'Neither side joined this class. Our team will review it.',
      ur: 'اس کلاس میں کوئی بھی فریق شامل نہیں ہوا۔ ہماری ٹیم اس کا جائزہ لے گی۔',
    },
    INTERRUPTED: {
      en: 'The class was interrupted. Our team will review it and arrange a replacement if needed.',
      ur: 'کلاس میں رکاوٹ آئی۔ ہماری ٹیم جائزہ لے کر ضرورت ہو تو متبادل کلاس طے کرے گی۔',
    },
  },
  missedUstad: {
    STUDENT_NO_SHOW: {
      en: 'The student did not join this class.',
      ur: 'طالب علم اس کلاس میں شامل نہیں ہوئے۔',
    },
    USTAD_NO_SHOW: {
      en: 'You did not join this class. Please arrange a replacement class with the student.',
      ur: 'آپ اس کلاس میں شامل نہیں ہوئے۔ براہِ کرم طالب علم کے ساتھ متبادل کلاس طے کریں۔',
    },
    BOTH_ABSENT: {
      en: 'Neither side joined this class. Our team will review it.',
      ur: 'اس کلاس میں کوئی بھی فریق شامل نہیں ہوا۔ ہماری ٹیم اس کا جائزہ لے گی۔',
    },
    INTERRUPTED: {
      en: 'The class was interrupted. Our team will review it.',
      ur: 'کلاس میں رکاوٹ آئی۔ ہماری ٹیم اس کا جائزہ لے گی۔',
    },
  },
  renewalStopLearner: {
    'ustad-unavailable': {
      en: 'Your Ustad is not taking classes at the moment.',
      ur: 'آپ کے استاد اس وقت کلاسز نہیں لے رہے۔',
    },
    'schedule-unavailable': {
      en: 'Your Ustad is not free often enough at your weekly times next period, for example because of time off or holidays.',
      ur: 'اگلی مدت میں آپ کے ہفتہ وار اوقات پر استاد کافی دن فارغ نہیں، مثلاً چھٹی یا تعطیلات کی وجہ سے۔',
    },
    'outside-availability': {
      en: 'Your weekly class times are no longer inside your Ustad’s teaching hours.',
      ur: 'آپ کے ہفتہ وار کلاس اوقات اب استاد کے تدریسی اوقات میں شامل نہیں۔',
    },
    'slot-unavailable': {
      en: 'One of your weekly class times is no longer free.',
      ur: 'آپ کا ایک ہفتہ وار کلاس وقت اب دستیاب نہیں۔',
    },
    'payer-turned-off': {
      en: 'Monthly renewal was turned off by the person paying for these classes.',
      ur: 'ان کلاسز کی ادائیگی کرنے والے نے ماہانہ تجدید بند کر دی ہے۔',
    },
  },
  renewalStopUstad: {
    'ustad-unavailable': {
      en: 'Your profile is not taking bookings at the moment.',
      ur: 'آپ کا پروفائل اس وقت بکنگ قبول نہیں کر رہا۔',
    },
    'schedule-unavailable': {
      en: 'You are not free often enough at the weekly times next period, for example because of time off or holidays.',
      ur: 'اگلی مدت میں ہفتہ وار اوقات پر آپ کافی دن فارغ نہیں، مثلاً چھٹی یا تعطیلات کی وجہ سے۔',
    },
    'outside-availability': {
      en: 'The weekly class times are no longer inside your availability. Update your availability or agree new weekly times to continue.',
      ur: 'ہفتہ وار کلاس اوقات اب آپ کی دستیابی میں شامل نہیں۔ جاری رکھنے کے لیے دستیابی اپ ڈیٹ کریں یا نئے ہفتہ وار اوقات طے کریں۔',
    },
    'slot-unavailable': {
      en: 'One of the weekly class times is already taken in your calendar.',
      ur: 'ہفتہ وار کلاس اوقات میں سے ایک آپ کے کیلنڈر میں پہلے سے مصروف ہے۔',
    },
    'payer-turned-off': {
      en: 'The person paying for these classes turned monthly renewal off.',
      ur: 'ان کلاسز کی ادائیگی کرنے والے نے ماہانہ تجدید بند کر دی ہے۔',
    },
  },
  conflictSource: {
    TIME_OFF: { en: 'your Ustad’s time off', ur: 'آپ کے استاد کی چھٹی' },
    HOLIDAY: { en: 'a platform holiday', ur: 'پلیٹ فارم کی تعطیل' },
  },
  conflictSourceUstad: {
    TIME_OFF: { en: 'your time off', ur: 'آپ کی چھٹی' },
    HOLIDAY: { en: 'a platform holiday', ur: 'پلیٹ فارم کی تعطیل' },
  },
  ticketCategory: {
    PAYMENT: { en: 'Payment', ur: 'ادائیگی' },
    BOOKING: { en: 'Booking', ur: 'بکنگ' },
    TEACHER_COMPLAINT: { en: 'Complaint about an Ustad', ur: 'استاد کے بارے میں شکایت' },
    STUDENT_COMPLAINT: { en: 'Complaint about a student', ur: 'طالب علم کے بارے میں شکایت' },
    TECHNICAL: { en: 'Technical', ur: 'تکنیکی مسئلہ' },
    VERIFICATION: { en: 'Verification', ur: 'تصدیق' },
    REFUND: { en: 'Refund', ur: 'رقم کی واپسی' },
    CHILD_SAFETY: { en: 'Child safety', ur: 'بچوں کا تحفظ' },
    GENERAL: { en: 'General', ur: 'عمومی' },
  },
  contactTopic: {
    GENERAL: { en: 'General question', ur: 'عمومی سوال' },
    ADMISSIONS: { en: 'Admissions', ur: 'داخلہ' },
    PRICING: { en: 'Pricing and payments', ur: 'فیس اور ادائیگی' },
    TEACHING: { en: 'Teaching with us', ur: 'ہمارے ساتھ پڑھانا' },
    TECHNICAL: { en: 'Technical help', ur: 'تکنیکی مدد' },
    PARTNERSHIP: { en: 'Partnership', ur: 'شراکت' },
    SAFEGUARDING: { en: 'Safeguarding concern', ur: 'تحفظ سے متعلق تشویش' },
  },
  /** Public Ustad ranks (PRD §6). */
  teacherRank: {
    CERTIFIED: { en: 'Certified', ur: 'مصدقہ' },
    ADVANCED: { en: 'Advanced', ur: 'ایڈوانسڈ' },
    EXPERT: { en: 'Expert', ur: 'ماہر' },
  },
  /** Security alert rules (modules/security alert-rules.ts, PRD §28). */
  securityRule: {
    'login-failures': { en: 'Repeated failed sign-ins', ur: 'بار بار ناکام سائن اِن' },
    'login-locked': {
      en: 'Account locked after failed sign-ins',
      ur: 'ناکام سائن اِن کے بعد اکاؤنٹ لاک',
    },
    'otp-guessing': { en: 'Repeated wrong phone codes', ur: 'بار بار غلط فون کوڈ' },
    'otp-locked': {
      en: 'Phone code locked after wrong attempts',
      ur: 'غلط کوششوں کے بعد فون کوڈ لاک',
    },
    'access-denied': { en: 'Repeated access refusals', ur: 'بار بار رسائی سے انکار' },
    'mfa-refused': {
      en: 'Staff actions without two-step sign-in',
      ur: 'دو مرحلہ سائن اِن کے بغیر عملے کی کارروائیاں',
    },
    'cnic-duplicate': {
      en: 'CNIC already used on another application',
      ur: 'شناختی کارڈ کسی اور درخواست پر استعمال ہو چکا ہے',
    },
    'file-infected': { en: 'Malware found in an upload', ur: 'اپ لوڈ کی گئی فائل میں وائرس ملا' },
    'file-scan-failed': {
      en: 'Uploads could not be scanned',
      ur: 'اپ لوڈ فائلوں کی جانچ نہیں ہو سکی',
    },
    'audit-chain': { en: 'Audit log integrity check failed', ur: 'آڈٹ لاگ کی جانچ ناکام ہو گئی' },
    'webhook-signature': { en: 'Webhooks with invalid signatures', ur: 'غلط دستخط والے ویب ہُکس' },
  },
  /** What an Ustad asked to change (PRD §6, §17). */
  changeKind: {
    PROFILE_DETAILS: { en: 'profile details', ur: 'پروفائل کی تفصیلات' },
    QUALIFICATION: { en: 'a new qualification', ur: 'نئی قابلیت' },
    PHOTO: { en: 'profile photo', ur: 'پروفائل تصویر' },
    INTRO_VIDEO: { en: 'introduction video', ur: 'تعارفی ویڈیو' },
    IDENTITY_DOCUMENTS: { en: 'identity documents', ur: 'شناختی دستاویزات' },
  },
  /** Why a class needs a staff decision (PRD §12). */
  missedStaff: {
    USTAD_NO_SHOW: {
      en: 'The Ustad did not join. Arrange a replacement class with the family.',
      ur: 'استاد صاحب شامل نہیں ہوئے۔ خاندان کے ساتھ متبادل کلاس طے کریں۔',
    },
    BOTH_ABSENT: {
      en: 'Neither side joined. Decide whether the class counts or is cancelled.',
      ur: 'کوئی بھی فریق شامل نہیں ہوا۔ فیصلہ کریں کہ کلاس شمار ہو یا منسوخ۔',
    },
    INTERRUPTED: {
      en: 'The class was interrupted by connection drops and came up short.',
      ur: 'کنکشن ٹوٹنے کی وجہ سے کلاس میں رکاوٹ آئی اور وقت پورا نہیں ہوا۔',
    },
    UNDER_REVIEW: {
      en: 'The class ended early or was stopped. Review it and decide the outcome.',
      ur: 'کلاس جلد ختم ہوئی یا روکی گئی۔ جائزہ لے کر نتیجہ طے کریں۔',
    },
  },
  /** Which outcome a participant disputed. */
  disputedStatus: {
    COMPLETED: { en: 'completed', ur: 'مکمل' },
    STUDENT_NO_SHOW: { en: 'student did not join', ur: 'طالب علم شامل نہیں ہوئے' },
    USTAD_NO_SHOW: { en: 'Ustad did not join', ur: 'استاد شامل نہیں ہوئے' },
  },
} as const satisfies Record<string, LabelTable>;

export type LabelName = keyof typeof LABELS | 'duration';

const FALLBACKS: Partial<Record<LabelName, Readonly<Record<Locale, string>>>> = {
  missedLearner: MISSED_DEFAULT,
  missedUstad: MISSED_DEFAULT,
  missedStaff: MISSED_DEFAULT,
};

export function isLabelName(value: string): value is LabelName {
  return value === 'duration' || Object.hasOwn(LABELS, value);
}

/** "30 minutes", "24 hours", "1 گھنٹہ". */
export function formatDuration(minutes: number, locale: Locale): string {
  if (minutes >= 60 && minutes % 60 === 0) {
    const hours = minutes / 60;
    if (locale === 'ur') {
      return hours === 1 ? '1 گھنٹہ' : `${hours} گھنٹے`;
    }
    return hours === 1 ? '1 hour' : `${hours} hours`;
  }
  if (locale === 'ur') {
    return `${minutes} منٹ`;
  }
  return minutes === 1 ? '1 minute' : `${minutes} minutes`;
}

export function lookupLabel(name: LabelName, value: string | number, locale: Locale): string {
  if (name === 'duration') {
    return formatDuration(Number(value), locale);
  }
  const table: LabelTable = LABELS[name];
  const entry = table[String(value)] ?? FALLBACKS[name];
  return entry ? entry[locale] : String(value);
}

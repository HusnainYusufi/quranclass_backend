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
} as const satisfies Record<string, LabelTable>;

export type LabelName = keyof typeof LABELS | 'duration';

const FALLBACKS: Partial<Record<LabelName, Readonly<Record<Locale, string>>>> = {
  missedLearner: MISSED_DEFAULT,
  missedUstad: MISSED_DEFAULT,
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

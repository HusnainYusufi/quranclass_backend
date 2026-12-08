import type { NotificationChannel } from '../../../generated/prisma/enums.js';
import type { TemplateDefinition } from './templates.js';

/**
 * Account and guardian templates (PRD §5, §19, §28): guardian confirmation
 * for minors, and suspension, reactivation and closure. Merged into TEMPLATES.
 *
 * The two `student.guardian_consent_request*` templates go to a guardian who
 * may have no account, so they are sent directly rather than through the
 * notification writer; their channel list is not used. They go to whatever
 * address the learner typed, so they greet generically and never echo the
 * guardian name the learner typed.
 *
 * NOTE: the Urdu copy is a first pass and needs review by a native speaker
 * before launch (tone, honorifics).
 */

const IN_APP: readonly NotificationChannel[] = ['IN_APP'];
const EMAIL: readonly NotificationChannel[] = ['IN_APP', 'EMAIL'];

export const ACCOUNT_TEMPLATES = {
  'student.guardian_consent_request': {
    channels: EMAIL,
    en: {
      title: 'Please confirm {learnerName}’s Quran Class account',
      body: 'Assalamu alaikum. {learnerName} has joined Quran Class and named you as their parent or guardian. As a minor, they can take classes only after you confirm, and you will book and pay for their classes from your own account. Open the link to confirm or decline. It works until {expiresAt}. If you do not know {learnerName}, decline or ignore this message.',
    },
    ur: {
      title: 'براہِ کرم {learnerName} کے قرآن کلاس اکاؤنٹ کی تصدیق کریں',
      body: 'السلام علیکم۔ {learnerName} نے قرآن کلاس میں شمولیت اختیار کی ہے اور آپ کو اپنا والد، والدہ یا سرپرست بتایا ہے۔ نابالغ ہونے کی وجہ سے وہ آپ کی تصدیق کے بعد ہی کلاسیں لے سکتے ہیں، اور ان کی کلاسوں کی بکنگ اور ادائیگی آپ اپنے اکاؤنٹ سے کریں گے۔ تصدیق یا انکار کے لیے لنک کھولیں۔ یہ {expiresAt} تک کام کرے گا۔ اگر آپ {learnerName} کو نہیں جانتے تو انکار کریں یا اس پیغام کو نظر انداز کر دیں۔',
    },
  },
  'student.guardian_consent_request.sms': {
    channels: EMAIL,
    en: {
      title: 'Guardian confirmation',
      body: '{learnerName} named you as their guardian. Confirm or decline:',
    },
    ur: {
      title: 'سرپرست کی تصدیق',
      body: '{learnerName} نے آپ کو اپنا سرپرست بتایا ہے۔ تصدیق یا انکار کریں:',
    },
  },
  'student.guardian_request_pending': {
    channels: IN_APP,
    en: {
      title: 'Guardian confirmation requested',
      body: '{learnerName} named you as their parent or guardian. Review the request to confirm or decline.',
    },
    ur: {
      title: 'سرپرست کی تصدیق کی درخواست',
      body: '{learnerName} نے آپ کو اپنا والد، والدہ یا سرپرست بتایا ہے۔ تصدیق یا انکار کے لیے درخواست دیکھیں۔',
    },
  },
  'student.guardian_consent_granted': {
    channels: EMAIL,
    en: {
      title: 'Your guardian confirmed your account',
      body: '{guardianName} confirmed your Quran Class account. They can now book classes for you, and you can join them from your dashboard.',
    },
    ur: {
      title: 'آپ کے سرپرست نے اکاؤنٹ کی تصدیق کر دی',
      body: '{guardianName} نے آپ کے قرآن کلاس اکاؤنٹ کی تصدیق کر دی ہے۔ اب وہ آپ کے لیے کلاسیں بک کر سکتے ہیں، اور آپ ڈیش بورڈ سے ان میں شامل ہو سکتے ہیں۔',
    },
  },
  'student.guardian_consent_declined': {
    channels: EMAIL,
    en: {
      title: 'Your guardian did not confirm',
      body: 'The person you named as your guardian declined to confirm your account. You can name a different parent or guardian in Settings.',
    },
    ur: {
      title: 'آپ کے سرپرست نے تصدیق نہیں کی',
      body: 'جس فرد کو آپ نے سرپرست بتایا تھا انہوں نے آپ کے اکاؤنٹ کی تصدیق سے انکار کر دیا۔ آپ ترتیبات میں کسی اور والد، والدہ یا سرپرست کا نام دے سکتے ہیں۔',
    },
  },
  'account.suspended': {
    channels: EMAIL,
    en: {
      title: 'Your account is suspended',
      body: 'Your Quran Class account has been suspended, so you cannot sign in for now. If you have questions, contact us through the website.',
    },
    ur: {
      title: 'آپ کا اکاؤنٹ معطل ہے',
      body: 'آپ کا قرآن کلاس اکاؤنٹ معطل کر دیا گیا ہے، اس لیے فی الحال آپ سائن اِن نہیں کر سکتے۔ کوئی سوال ہو تو ویب سائٹ کے ذریعے ہم سے رابطہ کریں۔',
    },
  },
  'account.reactivated': {
    channels: EMAIL,
    en: {
      title: 'Your account is active again',
      body: 'Your Quran Class account has been reactivated. You can sign in again.',
    },
    ur: {
      title: 'آپ کا اکاؤنٹ دوبارہ فعال ہے',
      body: 'آپ کا قرآن کلاس اکاؤنٹ دوبارہ فعال کر دیا گیا ہے۔ اب آپ پھر سے سائن اِن کر سکتے ہیں۔',
    },
  },
  'account.closed': {
    channels: EMAIL,
    en: {
      title: 'Your account is closed',
      body: 'Your Quran Class account is closed and you have been signed out on every device. If you did not ask for this, contact us through the website.',
    },
    ur: {
      title: 'آپ کا اکاؤنٹ بند ہو گیا',
      body: 'آپ کا قرآن کلاس اکاؤنٹ بند ہو گیا ہے اور ہر ڈیوائس سے آپ کو سائن آؤٹ کر دیا گیا ہے۔ اگر آپ نے یہ درخواست نہیں کی تو ویب سائٹ کے ذریعے ہم سے رابطہ کریں۔',
    },
  },
  'account.deactivated': {
    channels: EMAIL,
    en: {
      title: 'Your account is closed',
      body: 'Our team has closed your Quran Class account. If you have questions, contact us through the website.',
    },
    ur: {
      title: 'آپ کا اکاؤنٹ بند کر دیا گیا',
      body: 'ہماری ٹیم نے آپ کا قرآن کلاس اکاؤنٹ بند کر دیا ہے۔ کوئی سوال ہو تو ویب سائٹ کے ذریعے ہم سے رابطہ کریں۔',
    },
  },
} as const satisfies Record<string, TemplateDefinition>;

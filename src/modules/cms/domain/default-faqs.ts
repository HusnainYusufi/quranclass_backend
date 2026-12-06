/**
 * Factual FAQs about how the platform works, seeded once when the table is
 * empty so the public site is not blank. Content managers edit them freely.
 * Numbers that are settings (hours, prices) are deliberately not stated.
 * The Urdu text needs native-speaker review before launch.
 */
export interface DefaultFaq {
  readonly category: string;
  readonly en: { readonly question: string; readonly answer: string };
  readonly ur: { readonly question: string; readonly answer: string };
}

export const DEFAULT_FAQS: readonly DefaultFaq[] = [
  {
    category: 'booking',
    en: {
      question: 'How do I book an Ustad?',
      answer:
        'Choose an Ustad in the marketplace, pick a package and your weekly class times, and send a request. The Ustad accepts or declines it. Once accepted, you review and accept the class agreement and pay. Your classes are confirmed when the payment is verified.',
    },
    ur: {
      question: 'میں استاد کیسے بُک کروں؟',
      answer:
        'مارکیٹ پلیس سے استاد منتخب کریں، پیکج اور ہفتہ وار کلاس کے اوقات چنیں اور درخواست بھیجیں۔ استاد درخواست قبول یا مسترد کرتے ہیں۔ قبول ہونے پر آپ کلاس کا معاہدہ دیکھ کر قبول کرتے ہیں اور ادائیگی کرتے ہیں۔ ادائیگی کی تصدیق ہونے پر آپ کی کلاسیں کنفرم ہو جاتی ہیں۔',
    },
  },
  {
    category: 'payments',
    en: {
      question: 'How do I pay, and when is my payment confirmed?',
      answer:
        'Pay to one of the accounts shown on your invoice, for example by bank transfer, JazzCash or Easypaisa. Then upload the payment proof with the transaction ID. Our finance team confirms that the money has arrived before your classes are confirmed.',
    },
    ur: {
      question: 'میں ادائیگی کیسے کروں اور میری ادائیگی کب کنفرم ہوتی ہے؟',
      answer:
        'اپنی انوائس پر دیے گئے کسی اکاؤنٹ میں ادائیگی کریں، مثلاً بینک ٹرانسفر، جاز کیش یا ایزی پیسہ کے ذریعے۔ پھر ٹرانزیکشن آئی ڈی کے ساتھ ادائیگی کا ثبوت اپ لوڈ کریں۔ ہماری فنانس ٹیم رقم موصول ہونے کی تصدیق کرتی ہے، اس کے بعد آپ کی کلاسیں کنفرم ہوتی ہیں۔',
    },
  },
  {
    category: 'booking',
    en: {
      question: 'Is there a trial class?',
      answer:
        'When trial classes are offered, an eligible student can book a trial with an Ustad who offers one. The length and price of the trial are shown before you send the request.',
    },
    ur: {
      question: 'کیا ٹرائل کلاس دستیاب ہے؟',
      answer:
        'جب ٹرائل کلاسیں دستیاب ہوں تو اہل طالب علم ایسے استاد کے ساتھ ٹرائل کلاس بُک کر سکتا ہے جو ٹرائل دیتے ہوں۔ ٹرائل کا دورانیہ اور قیمت درخواست بھیجنے سے پہلے دکھائی جاتی ہے۔',
    },
  },
  {
    category: 'safety',
    en: {
      question: 'Are classes monitored?',
      answer:
        'Authorized moderators may observe live classes for safety and quality. They only listen and cannot speak, share video or download anything. You are told about this before you register and agree to it, and every observation is logged with its reason.',
    },
    ur: {
      question: 'کیا کلاسوں کی نگرانی کی جاتی ہے؟',
      answer:
        'مجاز ماڈریٹر حفاظت اور معیار کے لیے براہِ راست کلاسوں کا مشاہدہ کر سکتے ہیں۔ وہ صرف سنتے ہیں؛ نہ بول سکتے ہیں، نہ ویڈیو دکھا سکتے ہیں اور نہ کچھ ڈاؤن لوڈ کر سکتے ہیں۔ رجسٹریشن سے پہلے آپ کو اس سے آگاہ کیا جاتا ہے اور آپ اس پر رضامندی دیتے ہیں، اور ہر مشاہدہ اس کی وجہ کے ساتھ ریکارڈ کیا جاتا ہے۔',
    },
  },
  {
    category: 'safety',
    en: {
      question: 'Are classes recorded?',
      answer:
        'No. Class recording is turned off. If recording is ever offered, it will need your consent first.',
    },
    ur: {
      question: 'کیا کلاسیں ریکارڈ کی جاتی ہیں؟',
      answer:
        'نہیں۔ کلاس کی ریکارڈنگ بند ہے۔ اگر کبھی ریکارڈنگ کی سہولت دی گئی تو پہلے آپ کی رضامندی لی جائے گی۔',
    },
  },
  {
    category: 'ustads',
    en: {
      question: 'How are Ustads selected?',
      answer:
        'Every Ustad applies, has their identity and qualifications checked and is interviewed on recitation, Tajweed and teaching. Only approved Ustads appear in the marketplace.',
    },
    ur: {
      question: 'اساتذہ کا انتخاب کیسے کیا جاتا ہے؟',
      answer:
        'ہر استاد درخواست دیتے ہیں، ان کی شناخت اور اسناد کی جانچ کی جاتی ہے اور تلاوت، تجوید اور تدریس پر ان کا انٹرویو ہوتا ہے۔ صرف منظور شدہ اساتذہ مارکیٹ پلیس میں نظر آتے ہیں۔',
    },
  },
  {
    category: 'booking',
    en: {
      question: 'Can I cancel a booking?',
      answer:
        'Yes. Send a cancellation request from your booking. Our team reviews it against your class agreement, and any refund or credit follows that agreement.',
    },
    ur: {
      question: 'کیا میں بکنگ منسوخ کر سکتا ہوں؟',
      answer:
        'جی ہاں۔ اپنی بکنگ سے منسوخی کی درخواست بھیجیں۔ ہماری ٹیم آپ کے کلاس معاہدے کے مطابق اس کا جائزہ لیتی ہے، اور رقم کی واپسی یا کریڈٹ اسی معاہدے کے مطابق ہوتا ہے۔',
    },
  },
  {
    category: 'classes',
    en: {
      question: 'What happens if a class is missed?',
      answer:
        'Attendance is recorded automatically from the live classroom. What happens next, such as a replacement class, follows your class agreement.',
    },
    ur: {
      question: 'اگر کوئی کلاس رہ جائے تو کیا ہوتا ہے؟',
      answer:
        'حاضری براہِ راست کلاس روم سے خود بخود ریکارڈ ہوتی ہے۔ اس کے بعد کا عمل، مثلاً متبادل کلاس، آپ کے کلاس معاہدے کے مطابق ہوتا ہے۔',
    },
  },
  {
    category: 'families',
    en: {
      question: 'Can parents manage their children’s classes?',
      answer:
        'Yes. Parents add their children, book and pay for classes, and follow their progress. Ustads never see a child’s contact details.',
    },
    ur: {
      question: 'کیا والدین اپنے بچوں کی کلاسوں کا انتظام کر سکتے ہیں؟',
      answer:
        'جی ہاں۔ والدین اپنے بچوں کو شامل کرتے ہیں، کلاسیں بُک کرتے ہیں، ادائیگی کرتے ہیں اور ان کی پیش رفت دیکھتے ہیں۔ اساتذہ کو بچوں کی رابطہ معلومات کبھی نہیں دکھائی جاتیں۔',
    },
  },
];

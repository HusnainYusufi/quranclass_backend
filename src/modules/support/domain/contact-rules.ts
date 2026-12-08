import type { ContactTopic } from '../../../generated/prisma/enums.js';

/** Safeguarding concerns go only to staff with support.safeguarding (PRD §22). */
export function isSafeguardingTopic(topic: ContactTopic): boolean {
  return topic === 'SAFEGUARDING';
}

/** A resend of the same message within this window returns the first receipt. */
export const DUPLICATE_WINDOW_MS = 10 * 60_000;

/** Same sender, same words: whitespace and case do not make a new message. */
export function sameMessage(a: string, b: string): boolean {
  const normalise = (value: string) => value.replace(/\s+/g, ' ').trim().toLowerCase();
  return normalise(a) === normalise(b);
}

const COPY = {
  en: {
    subject: 'We received your message ({number})',
    greeting: 'Assalamu alaikum,',
    body: 'Thank you for contacting Quran Class. Our team will reply to this email address, usually within two working days.',
    reference: 'Your reference: {number}',
    safeguarding:
      'If a child is in immediate danger, please contact the police or local emergency services first.',
    footer: 'You are receiving this because this address was entered on our Contact page.',
  },
  ur: {
    subject: 'آپ کا پیغام موصول ہو گیا ({number})',
    greeting: 'السلام علیکم،',
    body: 'قرآن کلاس سے رابطہ کرنے کا شکریہ۔ ہماری ٹیم اسی ای میل پر جواب دے گی، عموماً دو کاروباری دنوں کے اندر۔',
    reference: 'آپ کا حوالہ نمبر: {number}',
    safeguarding:
      'اگر کسی بچے کو فوری خطرہ ہو تو براہِ کرم پہلے پولیس یا مقامی ہنگامی سروس سے رابطہ کریں۔',
    footer: 'یہ ای میل اس لیے آئی ہے کہ یہ پتہ ہمارے رابطہ صفحے پر درج کیا گیا۔',
  },
} as const;

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export interface ContactConfirmationInput {
  readonly number: string;
  readonly locale: 'en' | 'ur';
  readonly topic: ContactTopic;
}

/**
 * The visitor's confirmation email. Urdu copy is a first pass for native review,
 * like the notification templates. Anyone can enter any address on the form,
 * so the email carries no text the visitor typed (not even their name): it
 * cannot be used to send chosen words to a stranger.
 */
export function contactConfirmationEmail(input: ContactConfirmationInput): {
  subject: string;
  text: string;
  html: string;
} {
  const copy = COPY[input.locale];
  const fill = (text: string) => text.replaceAll('{number}', input.number);
  const lines = [
    fill(copy.greeting),
    copy.body,
    fill(copy.reference),
    ...(isSafeguardingTopic(input.topic) ? [copy.safeguarding] : []),
  ];
  const dir = input.locale === 'ur' ? 'rtl' : 'ltr';
  const font =
    input.locale === 'ur'
      ? "'Noto Nastaliq Urdu',serif;line-height:2"
      : 'Inter,Arial,sans-serif;line-height:1.55';
  const paragraphs = lines
    .map((line) => `<p style="font-size:16px;margin:0 0 12px">${escapeHtml(line)}</p>`)
    .join('');
  const html = `<!doctype html><html lang="${input.locale}" dir="${dir}"><body style="margin:0;background:#F7F8F5;color:#18221D;font-family:${font}"><div style="max-width:560px;margin:0 auto;padding:32px 24px"><p style="font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#174B36;margin:0 0 16px">Quran Class</p>${paragraphs}<p style="font-size:12px;color:#5b665f;border-top:1px solid rgba(24,34,29,.08);padding-top:16px;margin-top:32px">${escapeHtml(copy.footer)}</p></div></body></html>`;
  return {
    subject: fill(copy.subject),
    text: [...lines, copy.footer].join('\n\n'),
    html,
  };
}

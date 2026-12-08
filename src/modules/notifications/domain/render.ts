import type { PreferredLanguage } from '../../../generated/prisma/enums.js';
import { isLabelName, lookupLabel } from './labels.js';
import type { TemplateDefinition } from './templates.js';

export type TemplateData = Readonly<Record<string, string | number | null>>;

export interface RenderContext {
  readonly locale: PreferredLanguage;
  /** IANA time zone of the recipient. */
  readonly timeZone: string;
}

export interface Rendered {
  readonly title: string;
  readonly body: string;
}

const PLACEHOLDER = /\{(\w+)(?::(\w+))?\}/g;

function intlLocale(locale: PreferredLanguage): string {
  return locale === 'ur' ? 'ur-PK' : 'en-PK';
}

/** "Mon, 7 Dec, 6:00 pm PKT" in the recipient's zone and language. */
export function formatDateTime(iso: string, context: RenderContext): string {
  const instant = new Date(iso);
  if (Number.isNaN(instant.getTime())) {
    return iso;
  }
  return new Intl.DateTimeFormat(intlLocale(context.locale), {
    timeZone: context.timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(instant);
}

/**
 * ISO 4217 minor-unit exponents that differ from 2. Intl's CLDR data reports
 * cash digits (0 for PKR), so it cannot be used to read stored minor units.
 */
const MINOR_UNIT_EXPONENTS: Readonly<Record<string, number>> = {
  JPY: 0,
  KRW: 0,
  BHD: 3,
  KWD: 3,
  OMR: 3,
};

/** Minor units to a currency amount: 600000 PKR (paisa) → "Rs 6,000". */
export function formatMoney(minor: number, currency: string, locale: PreferredLanguage): string {
  const digits = MINOR_UNIT_EXPONENTS[currency] ?? 2;
  const amount = minor / 10 ** digits;
  const whole = Number.isInteger(amount);
  return new Intl.NumberFormat(intlLocale(locale), {
    style: 'currency',
    currency,
    minimumFractionDigits: whole ? 0 : digits,
    maximumFractionDigits: whole ? 0 : digits,
  }).format(amount);
}

function formatValue(
  key: string,
  value: string | number | null | undefined,
  data: TemplateData,
  context: RenderContext,
): string {
  if (value === null || value === undefined) {
    return '';
  }
  if (key.endsWith('At') && typeof value === 'string') {
    return formatDateTime(value, context);
  }
  if (key.endsWith('Minor') && typeof value === 'number') {
    const currency = typeof data['currency'] === 'string' ? data['currency'] : 'PKR';
    return formatMoney(value, currency, context.locale);
  }
  return String(value);
}

/** Fills `{key}` and `{key:label}` placeholders. Unknown keys render as empty text. */
export function interpolate(text: string, data: TemplateData, context: RenderContext): string {
  return text
    .replace(PLACEHOLDER, (_match, key: string, label: string | undefined) => {
      const value = data[key];
      if (label && isLabelName(label) && value !== null && value !== undefined) {
        return lookupLabel(label, value, context.locale);
      }
      return formatValue(key, value, data, context);
    })
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function renderTemplate(
  template: TemplateDefinition,
  data: TemplateData,
  context: RenderContext,
): Rendered {
  const text = template[context.locale];
  return {
    title: interpolate(text.title, data, context),
    body: interpolate(text.body, data, context),
  };
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const EMAIL_COPY = {
  en: {
    open: 'Open Quran Class',
    footer: 'You can choose which notifications you receive in your account settings.',
    invitationFooter:
      'You received this email because a learner on Quran Class named you as their guardian. If you were not expecting it, you can ignore it.',
  },
  ur: {
    open: 'قرآن کلاس کھولیں',
    footer: 'آپ اکاؤنٹ کی ترتیبات میں منتخب کر سکتے ہیں کہ کون سی اطلاعات موصول ہوں۔',
    invitationFooter:
      'یہ ای میل آپ کو اس لیے ملی کیونکہ قرآن کلاس پر ایک طالب علم نے آپ کو اپنا سرپرست بتایا ہے۔ اگر آپ کو اس کی توقع نہیں تھی تو اسے نظرانداز کر دیں۔',
  },
} as const;

export interface EmailContent {
  readonly subject: string;
  readonly text: string;
  readonly html: string;
}

/** A plain, accessible email in the recipient's language and direction. */
export function buildEmail(
  rendered: Rendered,
  url: string | null,
  locale: PreferredLanguage,
  /** `invitation`: for people without an account, who have no settings to change. */
  footer: 'settings' | 'invitation' = 'settings',
): EmailContent {
  const copy = {
    ...EMAIL_COPY[locale],
    footer:
      footer === 'invitation' ? EMAIL_COPY[locale].invitationFooter : EMAIL_COPY[locale].footer,
  };
  const dir = locale === 'ur' ? 'rtl' : 'ltr';
  const text = [rendered.body, url ? `${copy.open}: ${url}` : null, copy.footer]
    .filter((line): line is string => line !== null)
    .join('\n\n');
  const button = url
    ? `<p style="margin:24px 0"><a href="${escapeHtml(url)}" style="background:#174B36;color:#F7F8F5;padding:12px 20px;border-radius:8px;text-decoration:none;display:inline-block">${escapeHtml(copy.open)}</a></p>`
    : '';
  const html = `<!doctype html><html lang="${locale}" dir="${dir}"><body style="margin:0;background:#F7F8F5;color:#18221D;font-family:${locale === 'ur' ? "'Noto Nastaliq Urdu',serif;line-height:2" : 'Inter,Arial,sans-serif;line-height:1.55'}"><div style="max-width:560px;margin:0 auto;padding:32px 24px"><p style="font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#174B36;margin:0 0 16px">Quran Class</p><h1 style="font-size:22px;margin:0 0 12px">${escapeHtml(rendered.title)}</h1><p style="font-size:16px;margin:0">${escapeHtml(rendered.body)}</p>${button}<p style="font-size:12px;color:#5b665f;border-top:1px solid rgba(24,34,29,.08);padding-top:16px;margin-top:32px">${escapeHtml(copy.footer)}</p></div></body></html>`;
  return { subject: rendered.title, text, html };
}

const SMS_LIMIT = 320;

/** Short SMS text: brand, title and body, cut to two segments. */
export function buildSms(rendered: Rendered, locale: PreferredLanguage): string {
  const brand = locale === 'ur' ? 'قرآن کلاس' : 'Quran Class';
  const text = `${brand}: ${rendered.title}. ${rendered.body}`;
  return text.length <= SMS_LIMIT ? text : `${text.slice(0, SMS_LIMIT - 1)}…`;
}

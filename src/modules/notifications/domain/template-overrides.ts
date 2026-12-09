import type { PreferredLanguage } from '../../../generated/prisma/enums.js';
import { LABELS } from './labels.js';
import type { TemplateData } from './render.js';
import type { TemplateDefinition, TemplateText } from './templates.js';

/** Staff text for one language of one template; null fields keep the built-in text. */
export interface OverrideText {
  readonly title: string;
  readonly body: string;
}

export type TemplateOverrides = Partial<Record<PreferredLanguage, OverrideText>>;

const PLACEHOLDER = /\{(\w+)(?::(\w+))?\}/g;

/** Every `{key}` or `{key:label}` token in a text, as written. */
export function placeholdersOf(text: string): string[] {
  return [...text.matchAll(PLACEHOLDER)].map((match) => match[0]);
}

/**
 * The tokens an edited text may use: those of the built-in template in either
 * language, plus `{recipientName}`. Anything else would render as empty text
 * at send time, so it is refused when staff save.
 */
export function allowedPlaceholders(template: TemplateDefinition): Set<string> {
  const allowed = new Set(['{recipientName}']);
  for (const text of [template.en, template.ur]) {
    for (const token of [...placeholdersOf(text.title), ...placeholdersOf(text.body)]) {
      allowed.add(token);
    }
  }
  return allowed;
}

/** Tokens in `text` that the template does not provide. */
export function unknownPlaceholders(text: OverrideText, template: TemplateDefinition): string[] {
  const allowed = allowedPlaceholders(template);
  return [...new Set([...placeholdersOf(text.title), ...placeholdersOf(text.body)])].filter(
    (token) => !allowed.has(token),
  );
}

/** The built-in template with staff text laid over it, language by language. */
export function applyOverrides(
  template: TemplateDefinition,
  overrides: TemplateOverrides | undefined,
): TemplateDefinition {
  if (!overrides || (!overrides.en && !overrides.ur)) {
    return template;
  }
  const pick = (locale: PreferredLanguage): TemplateText => overrides[locale] ?? template[locale];
  return { channels: template.channels, en: pick('en'), ur: pick('ur') };
}

/**
 * Example values for a preview: dates a day ahead, money as Rs 2,500, and the
 * first entry of a label table, so staff see realistic text.
 */
export function sampleData(template: TemplateDefinition, now: Date = new Date()): TemplateData {
  const data: Record<string, string | number | null> = {
    recipientName: 'Ayesha Khan',
    currency: 'PKR',
  };
  for (const token of allowedPlaceholders(template)) {
    const [, key, label] = /\{(\w+)(?::(\w+))?\}/.exec(token) ?? [];
    if (!key || key in data) {
      continue;
    }
    if (label && label in LABELS) {
      data[key] = Object.keys(LABELS[label as keyof typeof LABELS])[0] ?? key;
    } else if (key.endsWith('At')) {
      data[key] = new Date(now.getTime() + 24 * 3_600_000).toISOString();
    } else if (key.endsWith('Minor')) {
      data[key] = 250_000;
    } else if (/count|minutes|days|hours/i.test(key)) {
      data[key] = 3;
    } else {
      data[key] = `[${key}]`;
    }
  }
  return data;
}

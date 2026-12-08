/**
 * Tajweed topics a lesson, assessment or progress record can name (PRD §13:
 * Makharij and rules). Keys only; the portal translates the labels. These are
 * names of rules, not Quranic text.
 */
export const TAJWEED_TOPICS = [
  'makharij',
  'sifaat',
  'heavy-light-letters',
  'noon-sakinah-tanween',
  'meem-sakinah',
  'ghunnah',
  'qalqalah',
  'madd',
  'ra-rules',
  'lam-rules',
  'hamzat-al-wasl',
  'waqf-ibtida',
] as const;

export type TajweedTopic = (typeof TAJWEED_TOPICS)[number];

export function isTajweedTopic(value: string): value is TajweedTopic {
  return (TAJWEED_TOPICS as readonly string[]).includes(value);
}

/** Bounds for Qaida references; Qaida editions differ, so only sanity limits apply. */
export const QAIDA_MAX_LESSON = 60;
export const QAIDA_MAX_PAGE = 300;

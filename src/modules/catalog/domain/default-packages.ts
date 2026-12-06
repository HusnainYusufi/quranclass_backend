import type { BookingType } from '../../../generated/prisma/enums.js';

export interface DefaultPackage {
  readonly key: string;
  readonly name: string;
  /** Urdu names need native-speaker review before launch. */
  readonly nameUr: string;
  readonly description: string;
  readonly type: BookingType;
  readonly sessionsPerWeek: number;
  readonly durationMinutes: number;
  readonly sessionCount: number;
  readonly sortOrder: number;
}

/**
 * Packages created on first start when the table is empty (PRD §8 booking
 * types). Admins can change or deactivate them later; seeding never runs again.
 */
export const DEFAULT_PACKAGES: readonly DefaultPackage[] = [
  {
    key: 'trial',
    name: 'Trial class',
    nameUr: 'آزمائشی کلاس',
    description: 'One short class to meet the Ustad before booking.',
    type: 'TRIAL',
    sessionsPerWeek: 0,
    durationMinutes: 20,
    sessionCount: 1,
    sortOrder: 0,
  },
  {
    key: 'single-30',
    name: 'Single class, 30 minutes',
    nameUr: 'ایک کلاس، 30 منٹ',
    description: 'One 30-minute class at the hourly rate.',
    type: 'HOURLY',
    sessionsPerWeek: 0,
    durationMinutes: 30,
    sessionCount: 1,
    sortOrder: 10,
  },
  {
    key: 'single-60',
    name: 'Single class, 60 minutes',
    nameUr: 'ایک کلاس، 60 منٹ',
    description: 'One 60-minute class at the hourly rate.',
    type: 'HOURLY',
    sessionsPerWeek: 0,
    durationMinutes: 60,
    sessionCount: 1,
    sortOrder: 11,
  },
  {
    key: 'monthly-3x30',
    name: 'Monthly, 3 days a week, 30 minutes',
    nameUr: 'ماہانہ، ہفتے میں 3 دن، 30 منٹ',
    description: 'Three 30-minute classes every week, renewed monthly.',
    type: 'MONTHLY',
    sessionsPerWeek: 3,
    durationMinutes: 30,
    sessionCount: 1,
    sortOrder: 20,
  },
  {
    key: 'monthly-5x30',
    name: 'Monthly, 5 days a week, 30 minutes',
    nameUr: 'ماہانہ، ہفتے میں 5 دن، 30 منٹ',
    description: 'Five 30-minute classes every week, renewed monthly.',
    type: 'MONTHLY',
    sessionsPerWeek: 5,
    durationMinutes: 30,
    sessionCount: 1,
    sortOrder: 21,
  },
  {
    key: 'monthly-5x60',
    name: 'Monthly, 5 days a week, 60 minutes',
    nameUr: 'ماہانہ، ہفتے میں 5 دن، 60 منٹ',
    description: 'Five 60-minute classes every week, renewed monthly.',
    type: 'MONTHLY',
    sessionsPerWeek: 5,
    durationMinutes: 60,
    sessionCount: 1,
    sortOrder: 22,
  },
  {
    key: 'revision-30',
    name: 'Revision class, 30 minutes',
    nameUr: 'دہرائی کلاس، 30 منٹ',
    description: 'One 30-minute revision (dohrai) class at the hourly rate.',
    type: 'REVISION',
    sessionsPerWeek: 0,
    durationMinutes: 30,
    sessionCount: 1,
    sortOrder: 30,
  },
];

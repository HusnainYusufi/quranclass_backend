import { z } from 'zod';

/** True for any IANA timezone the runtime knows, for example "Asia/Karachi". */
export function isValidTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export const timeZoneSchema = z
  .string()
  .trim()
  .refine(isValidTimeZone, 'Must be an IANA timezone, for example Asia/Karachi.');

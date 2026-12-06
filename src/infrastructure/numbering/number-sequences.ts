import { Injectable } from '@nestjs/common';
import type { Tx } from '../prisma/prisma.service.js';

/**
 * Gap-tolerant counters for human-readable numbers such as INV-2026-000042.
 * Runs in the caller's transaction, so a rolled-back create gives its number back.
 */
@Injectable()
export class NumberSequences {
  async next(tx: Tx, key: string): Promise<number> {
    const rows = await tx.$queryRaw<{ value: number }[]>`
      INSERT INTO number_sequences (key, value, updated_at) VALUES (${key}, 1, now())
      ON CONFLICT (key) DO UPDATE SET value = number_sequences.value + 1, updated_at = now()
      RETURNING value`;
    const value = rows[0]?.value;
    if (value === undefined) {
      throw new Error(`Sequence ${key} returned no value`);
    }
    return value;
  }

  /** "INV-2026-000042": prefix, year of `at` (UTC) and a yearly counter. */
  async yearly(tx: Tx, prefix: string, at: Date = new Date()): Promise<string> {
    const year = at.getUTCFullYear();
    const value = await this.next(tx, `${prefix}-${year}`);
    return `${prefix}-${year}-${String(value).padStart(6, '0')}`;
  }

  /** "TKT-000123": prefix and a counter that never resets. */
  async plain(tx: Tx, prefix: string): Promise<string> {
    const value = await this.next(tx, prefix);
    return `${prefix}-${String(value).padStart(6, '0')}`;
  }
}

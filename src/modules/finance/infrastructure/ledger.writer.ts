import { Injectable } from '@nestjs/common';
import type { Tx } from '../../../infrastructure/prisma/prisma.service.js';
import type { JournalDraft } from '../domain/journals.js';

/**
 * Posts journals. Ledger rows are append-only (a trigger rejects UPDATE and
 * DELETE) and each journal must balance at commit (a deferred constraint
 * trigger). A journal is unique per kind and reference, so a retried event
 * never posts twice.
 */
@Injectable()
export class LedgerWriter {
  /** Returns the journal ID, or null when the draft was empty or already posted. */
  async post(
    tx: Tx,
    draft: JournalDraft | null,
    createdById: string | null,
  ): Promise<string | null> {
    if (!draft) {
      return null;
    }
    const existing = await tx.ledgerJournal.findUnique({
      where: {
        kind_referenceType_referenceId: {
          kind: draft.kind,
          referenceType: draft.referenceType,
          referenceId: draft.referenceId,
        },
      },
      select: { id: true },
    });
    if (existing) {
      return null;
    }
    const journal = await tx.ledgerJournal.create({
      data: {
        kind: draft.kind,
        referenceType: draft.referenceType,
        referenceId: draft.referenceId,
        memo: draft.memo,
        createdById,
        entries: {
          create: draft.lines.map((line) => ({
            account: line.account,
            teacherId: line.teacherId ?? null,
            amountMinor: line.amountMinor,
            currency: draft.currency,
          })),
        },
      },
      select: { id: true },
    });
    return journal.id;
  }
}

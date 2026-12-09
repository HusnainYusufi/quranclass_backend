import { Injectable } from '@nestjs/common';
import type { Tx } from '../../../infrastructure/prisma/prisma.service.js';

/**
 * How much of an invoice's money still sits in deferred revenue: what came in
 * (payments, credit used) minus what classes released, refunds paid and
 * credit returned. Read from the ledger journals tied to the invoice, its
 * payments, refunds and credit entries, and the sessions of its period.
 */
@Injectable()
export class DeferredRevenue {
  async forInvoice(tx: Tx, invoiceId: string): Promise<number> {
    const rows = await tx.$queryRaw<{ deferred: number | null }[]>`
      SELECT (-COALESCE(SUM(le.amount_minor), 0))::int AS deferred
      FROM ledger_entries le
      JOIN ledger_journals lj ON lj.id = le.journal_id
      JOIN invoices i ON i.id = ${invoiceId}::uuid
      WHERE le.account = 'DEFERRED_REVENUE'
        AND (
          (lj.reference_type = 'payment'
            AND lj.reference_id IN (SELECT p.id FROM payments p WHERE p.invoice_id = i.id))
          OR (lj.reference_type = 'refund'
            AND lj.reference_id IN (SELECT r.id FROM refunds r WHERE r.invoice_id = i.id))
          OR (lj.reference_type = 'credit_entry'
            AND lj.reference_id IN (SELECT c.id FROM credit_entries c WHERE c.invoice_id = i.id))
          OR (i.period_id IS NOT NULL AND lj.reference_type = 'session'
            AND lj.reference_id IN (SELECT cs.id FROM class_sessions cs WHERE cs.period_id = i.period_id))
          OR (i.period_id IS NOT NULL AND lj.reference_type = 'earning'
            AND lj.reference_id IN (
              SELECT te.id FROM teacher_earnings te
              JOIN class_sessions cs ON cs.id = te.session_id
              WHERE cs.period_id = i.period_id
            ))
        )
    `;
    return rows[0]?.deferred ?? 0;
  }
}

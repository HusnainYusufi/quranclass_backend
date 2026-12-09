import { Injectable } from '@nestjs/common';
import { type Page, toPage } from '../../../common/http/pagination.js';
import type { LedgerAccount } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { TeachersFacade } from '../../teachers/index.js';
import type { JournalListQuery, JournalView, TrialBalance } from '../finance.contracts.js';

const ACCOUNTS: readonly LedgerAccount[] = [
  'PLATFORM_CASH',
  'DEFERRED_REVENUE',
  'TEACHER_PAYABLE',
  'PLATFORM_REVENUE',
  'REFUNDS_PAYABLE',
  'CUSTOMER_CREDIT',
];

/** Read side of the ledger for finance staff (ledger.read). */
@Injectable()
export class LedgerQueries {
  constructor(
    private readonly prisma: PrismaService,
    private readonly teachers: TeachersFacade,
  ) {}

  async journals(query: JournalListQuery): Promise<Page<JournalView>> {
    const rows = await this.prisma.ledgerJournal.findMany({
      where: {
        ...(query.kind ? { kind: query.kind } : {}),
        ...(query.referenceId ? { referenceId: query.referenceId } : {}),
        ...(query.cursor ? { id: { lt: query.cursor } } : {}),
      },
      include: { entries: { orderBy: { id: 'asc' } } },
      orderBy: { id: 'desc' },
      take: query.limit + 1,
    });
    const page = toPage(rows, query.limit);
    return {
      items: page.items.map((journal) => ({
        id: journal.id,
        kind: journal.kind,
        referenceType: journal.referenceType,
        referenceId: journal.referenceId,
        memo: journal.memo,
        createdById: journal.createdById,
        createdAt: journal.createdAt.toISOString(),
        entries: journal.entries.map((entry) => ({
          account: entry.account,
          teacherId: entry.teacherId,
          amountMinor: entry.amountMinor,
          currency: entry.currency,
        })),
      })),
      nextCursor: page.nextCursor,
    };
  }

  /** Debits, credits and balances per account, plus what each Ustad is owed. */
  async trialBalance(): Promise<TrialBalance> {
    const [debits, credits, payables] = await Promise.all([
      this.prisma.ledgerEntry.groupBy({
        by: ['account'],
        where: { currency: 'PKR', amountMinor: { gt: 0 } },
        _sum: { amountMinor: true },
      }),
      this.prisma.ledgerEntry.groupBy({
        by: ['account'],
        where: { currency: 'PKR', amountMinor: { lt: 0 } },
        _sum: { amountMinor: true },
      }),
      this.prisma.ledgerEntry.groupBy({
        by: ['teacherId'],
        where: { currency: 'PKR', account: 'TEACHER_PAYABLE' },
        _sum: { amountMinor: true },
      }),
    ]);
    const accounts = ACCOUNTS.map((account) => {
      const debitMinor = debits.find((row) => row.account === account)?._sum.amountMinor ?? 0;
      const creditMinor = -(credits.find((row) => row.account === account)?._sum.amountMinor ?? 0);
      return { account, debitMinor, creditMinor, balanceMinor: debitMinor - creditMinor };
    });
    const owed = payables
      .filter((row): row is typeof row & { teacherId: string } => row.teacherId !== null)
      .map((row) => ({ teacherId: row.teacherId, owedMinor: -(row._sum.amountMinor ?? 0) }))
      .filter((row) => row.owedMinor !== 0);
    const names = await this.teachers.findSummaries(owed.map((row) => row.teacherId));
    return {
      currency: 'PKR',
      accounts,
      totalMinor: accounts.reduce((sum, row) => sum + row.balanceMinor, 0),
      teacherPayables: owed.map((row) => ({
        ...row,
        displayName: names.get(row.teacherId)?.displayName ?? null,
      })),
    };
  }
}

import { describe, expect, it } from 'vitest';
import { buildFinanceReport, type FinanceRow } from './finance-report.js';

const row = (month: string, currency: string, values: Partial<FinanceRow> = {}): FinanceRow => ({
  month,
  currency,
  cashInMinor: 0,
  revenueMinor: 0,
  refundsMinor: 0,
  payoutsMinor: 0,
  ...values,
});

describe('buildFinanceReport', () => {
  it('keeps empty months and nets cash per month', () => {
    const report = buildFinanceReport(
      ['2026-01', '2026-02', '2026-03'],
      [
        row('2026-01', 'PKR', { cashInMinor: 1_000_000, revenueMinor: 150_000 }),
        row('2026-03', 'PKR', {
          cashInMinor: 500_000,
          refundsMinor: 100_000,
          payoutsMinor: 300_000,
        }),
      ],
    );
    expect(report.months.map((month) => month.month)).toEqual(['2026-01', '2026-02', '2026-03']);
    expect(report.months[1]?.totals).toEqual([]);
    expect(report.months[2]?.totals[0]?.netCashMinor).toBe(100_000);
    expect(report.totals).toEqual([
      {
        currency: 'PKR',
        cashInMinor: 1_500_000,
        revenueMinor: 150_000,
        refundsMinor: 100_000,
        payoutsMinor: 300_000,
        netCashMinor: 1_100_000,
      },
    ]);
  });

  it('never adds amounts across currencies', () => {
    const report = buildFinanceReport(
      ['2026-01'],
      [
        row('2026-01', 'USD', { cashInMinor: 5_000 }),
        row('2026-01', 'PKR', { cashInMinor: 9_000 }),
      ],
    );
    expect(report.totals.map((total) => [total.currency, total.cashInMinor])).toEqual([
      ['PKR', 9_000],
      ['USD', 5_000],
    ]);
  });
});

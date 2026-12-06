/** One currency's ledger movements in one month, in integer minor units. */
export interface FinanceRow {
  readonly month: string;
  readonly currency: string;
  readonly cashInMinor: number;
  readonly revenueMinor: number;
  readonly refundsMinor: number;
  readonly payoutsMinor: number;
}

export interface FinanceTotals {
  readonly currency: string;
  readonly cashInMinor: number;
  readonly revenueMinor: number;
  readonly refundsMinor: number;
  readonly payoutsMinor: number;
  readonly netCashMinor: number;
}

export interface FinanceMonth {
  readonly month: string;
  readonly totals: FinanceTotals[];
}

function totals(currency: string, rows: readonly FinanceRow[]): FinanceTotals {
  const sum = (pick: (row: FinanceRow) => number) => rows.reduce((acc, row) => acc + pick(row), 0);
  const cashInMinor = sum((row) => row.cashInMinor);
  const refundsMinor = sum((row) => row.refundsMinor);
  const payoutsMinor = sum((row) => row.payoutsMinor);
  return {
    currency,
    cashInMinor,
    revenueMinor: sum((row) => row.revenueMinor),
    refundsMinor,
    payoutsMinor,
    netCashMinor: cashInMinor - refundsMinor - payoutsMinor,
  };
}

function byCurrency(rows: readonly FinanceRow[]): FinanceTotals[] {
  const currencies = [...new Set(rows.map((row) => row.currency))].sort();
  return currencies.map((currency) =>
    totals(
      currency,
      rows.filter((row) => row.currency === currency),
    ),
  );
}

/** Lays the rows over every month of the range and totals each currency. */
export function buildFinanceReport(
  months: readonly string[],
  rows: readonly FinanceRow[],
): { months: FinanceMonth[]; totals: FinanceTotals[] } {
  return {
    months: months.map((month) => ({
      month,
      totals: byCurrency(rows.filter((row) => row.month === month)),
    })),
    totals: byCurrency(rows),
  };
}

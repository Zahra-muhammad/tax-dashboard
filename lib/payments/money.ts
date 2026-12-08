/**
 * The money figures, defined once: the dashboard's Money panel and the Payments page both
 * use these, so every figure equals the total of the list it opens. Pure functions; amounts
 * in fils.
 *
 * - Invoiced: invoices issued this month (their totals).
 * - Received: payments made this month.
 * - Outstanding: what is still owed on raised invoices (raised, partly paid or overdue).
 *   Invoices not raised yet are not owed yet: they are "Ready to raise", a list of its own.
 */
export interface MoneyInvoice {
  status: string;
  total_fils: number;
  issued_at: string | null;
  /** payments not archived */
  payments: { amount_fils: number; paid_at: string }[];
}

export const OUTSTANDING_STATUSES = ["raised", "partly_paid", "overdue"] as const;

export type MoneyList = "issued_this_month" | "paid_this_month" | "outstanding";

const paidOf = (i: MoneyInvoice) => i.payments.reduce((s, p) => s + p.amount_fils, 0);
const paidIn = (i: MoneyInvoice, month: string) => i.payments.filter((p) => p.paid_at.slice(0, 7) === month).reduce((s, p) => s + p.amount_fils, 0);

/** Is this invoice on the list a money figure opens? `month` is "YYYY-MM". */
export function onMoneyList(i: MoneyInvoice, list: MoneyList, month: string): boolean {
  switch (list) {
    case "issued_this_month":
      return i.issued_at?.slice(0, 7) === month;
    case "paid_this_month":
      return paidIn(i, month) > 0;
    case "outstanding":
      return (OUTSTANDING_STATUSES as readonly string[]).includes(i.status);
  }
}

/** What one invoice adds to a figure. */
export function moneyAmount(i: MoneyInvoice, list: MoneyList, month: string): number {
  if (!onMoneyList(i, list, month)) return 0;
  switch (list) {
    case "issued_this_month":
      return i.total_fils;
    case "paid_this_month":
      return paidIn(i, month);
    case "outstanding":
      return Math.max(0, i.total_fils - paidOf(i));
  }
}

export function moneyFigures(invoices: readonly MoneyInvoice[], month: string): { invoiced: number; received: number; outstanding: number } {
  const total = (list: MoneyList) => invoices.reduce((s, i) => s + moneyAmount(i, list, month), 0);
  return { invoiced: total("issued_this_month"), received: total("paid_this_month"), outstanding: total("outstanding") };
}

/** The money figures, defined once for the dashboard and the Payments page (lib/payments/money.ts). */
import { describe, expect, it } from "vitest";
import { moneyAmount, moneyFigures, onMoneyList, type MoneyInvoice } from "@/lib/payments/money";

const inv = (status: string, total: number, issued: string | null, payments: [number, string][] = []): MoneyInvoice => ({
  status,
  total_fils: total,
  issued_at: issued,
  payments: payments.map(([amount_fils, paid_at]) => ({ amount_fils, paid_at })),
});

const MONTH = "2026-11";
const invoices = [
  inv("raised", 105_000, "2026-11-03"), // issued this month, nothing paid
  inv("partly_paid", 210_000, "2026-10-20", [[100_000, "2026-11-05"]]), // paid in part this month
  inv("received", 52_500, "2026-11-01", [[52_500, "2026-11-10"]]), // issued and paid this month
  inv("overdue", 80_000, "2026-09-01", [[10_000, "2026-10-01"]]), // paid in part last month
  inv("to_raise", 999_000, null), // not raised yet: not owed yet
];

describe("money figures", () => {
  it("invoiced, received and outstanding this month", () => {
    expect(moneyFigures(invoices, MONTH)).toEqual({
      invoiced: 105_000 + 52_500,
      received: 100_000 + 52_500,
      outstanding: 105_000 + (210_000 - 100_000) + (80_000 - 10_000),
    });
  });

  it("each figure is exactly the total of the list it opens", () => {
    for (const list of ["issued_this_month", "paid_this_month", "outstanding"] as const) {
      const shown = invoices.filter((i) => onMoneyList(i, list, MONTH));
      const total = shown.reduce((s, i) => s + moneyAmount(i, list, MONTH), 0);
      const key = list === "issued_this_month" ? "invoiced" : list === "paid_this_month" ? "received" : "outstanding";
      expect(total, list).toBe(moneyFigures(invoices, MONTH)[key]);
    }
  });

  it("an invoice not raised yet is not outstanding (it is 'Ready to raise')", () => {
    expect(onMoneyList(inv("to_raise", 1, null), "outstanding", MONTH)).toBe(false);
  });
});

/**
 * Monthly report: tasks filed per person and per tax, revenue invoiced and
 * received. Pure function; the same data feeds the page, Excel and PDF.
 *
 * - Filed: tasks with a filed date in the month (Dubai time).
 * - Invoiced: tax invoices issued in the month (amount before VAT, VAT, total),
 *   less credit notes issued in the month.
 * - Received: payments received in the month.
 */
import { formatAed } from "../money";

export const TAXES = ["CT", "VAT", "TP", "EINV", "P2"] as const;
export type Tax = (typeof TAXES)[number];

export interface ReportInput {
  month: string; // "YYYY-MM"
  filed: { filed_at: string; assignee_id: string | null; tax: Tax }[];
  invoices: { invoice_no: string | null; client_name: string; issued_at: string | null; amount_fils: number; vat_fils: number; total_fils: number }[];
  creditNotes: { credit_note_no: string; issued_at: string; amount_fils: number; vat_fils: number; total_fils: number }[];
  payments: { paid_at: string; amount_fils: number; client_name: string; invoice_no: string | null }[];
  names: Map<string, string>;
}

export interface MonthlyReport {
  month: string;
  label: string;
  filedByPerson: { name: string; byTax: Record<Tax, number>; total: number }[];
  filedByTax: Record<Tax, number>;
  filedTotal: number;
  invoiced: { count: number; amountFils: number; vatFils: number; totalFils: number };
  credited: { count: number; amountFils: number; vatFils: number; totalFils: number };
  netInvoicedFils: number;
  received: { count: number; totalFils: number };
  invoiceList: ReportInput["invoices"];
  paymentList: ReportInput["payments"];
}

export function isMonth(v: unknown): v is string {
  return typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
}

export function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y ?? 2000, (m ?? 1) - 1, 1)));
}

/** First and last day of the month, as dates. */
export function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y ?? 2000, m ?? 1, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, "0")}` };
}

export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y ?? 2000, (m ?? 1) - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

const dubaiMonth = (ts: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dubai", year: "numeric", month: "2-digit" }).format(new Date(ts)).slice(0, 7);

const zero = (): Record<Tax, number> => ({ CT: 0, VAT: 0, TP: 0, EINV: 0, P2: 0 });

export function buildMonthlyReport(input: ReportInput): MonthlyReport {
  const inMonth = (d: string | null) => d !== null && d.slice(0, 7) === input.month;
  const filed = input.filed.filter((t) => dubaiMonth(t.filed_at) === input.month);
  const per = new Map<string, Record<Tax, number>>();
  const byTax = zero();
  for (const t of filed) {
    const name = t.assignee_id ? (input.names.get(t.assignee_id) ?? "Former staff member") : "Not assigned";
    const row = per.get(name) ?? zero();
    row[t.tax] += 1;
    per.set(name, row);
    byTax[t.tax] += 1;
  }
  const filedByPerson = [...per.entries()]
    .map(([name, r]) => ({ name, byTax: r, total: TAXES.reduce((s, k) => s + r[k], 0) }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));

  const invoices = input.invoices.filter((i) => inMonth(i.issued_at)).sort((a, b) => (a.invoice_no ?? "").localeCompare(b.invoice_no ?? ""));
  const notes = input.creditNotes.filter((c) => inMonth(c.issued_at));
  const payments = input.payments.filter((p) => inMonth(p.paid_at)).sort((a, b) => a.paid_at.localeCompare(b.paid_at));
  const sum = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((s, x) => s + f(x), 0);
  const invoiced = { count: invoices.length, amountFils: sum(invoices, (i) => i.amount_fils), vatFils: sum(invoices, (i) => i.vat_fils), totalFils: sum(invoices, (i) => i.total_fils) };
  const credited = { count: notes.length, amountFils: sum(notes, (c) => c.amount_fils), vatFils: sum(notes, (c) => c.vat_fils), totalFils: sum(notes, (c) => c.total_fils) };

  return {
    month: input.month,
    label: monthLabel(input.month),
    filedByPerson,
    filedByTax: byTax,
    filedTotal: filed.length,
    invoiced,
    credited,
    netInvoicedFils: invoiced.amountFils - credited.amountFils,
    received: { count: payments.length, totalFils: sum(payments, (p) => p.amount_fils) },
    invoiceList: invoices,
    paymentList: payments,
  };
}

/** Sheets for the Excel download. */
export function reportSheets(r: MonthlyReport): { name: string; rows: Record<string, string | number | null>[] }[] {
  return [
    {
      name: "Summary",
      rows: [
        { Item: "Month", Value: r.label },
        { Item: "Tasks filed", Value: r.filedTotal },
        ...TAXES.map((t) => ({ Item: `Filed: ${t}`, Value: r.filedByTax[t] })),
        { Item: "Invoices issued", Value: r.invoiced.count },
        { Item: "Invoiced before VAT", Value: formatAed(r.invoiced.amountFils) },
        { Item: "VAT invoiced", Value: formatAed(r.invoiced.vatFils) },
        { Item: "Credit notes (before VAT)", Value: formatAed(r.credited.amountFils) },
        { Item: "Net revenue invoiced (before VAT)", Value: formatAed(r.netInvoicedFils) },
        { Item: "Payments received", Value: formatAed(r.received.totalFils) },
      ],
    },
    {
      name: "Filed per person",
      rows: r.filedByPerson.map((p) => ({ Person: p.name, ...Object.fromEntries(TAXES.map((t) => [t, p.byTax[t]])), Total: p.total })),
    },
    {
      name: "Invoices",
      rows: r.invoiceList.map((i) => ({ Invoice: i.invoice_no, Client: i.client_name, Issued: i.issued_at, "Before VAT": formatAed(i.amount_fils), VAT: formatAed(i.vat_fils), Total: formatAed(i.total_fils) })),
    },
    {
      name: "Payments",
      rows: r.paymentList.map((p) => ({ Date: p.paid_at, Client: p.client_name, Invoice: p.invoice_no, Amount: formatAed(p.amount_fils) })),
    },
  ];
}

import { describe, expect, it } from "vitest";
import { isoDate } from "../tax-rules/dates";
import { applyTaskQuery, type FilterContext, type TaskRow } from "../tasks/model";
import { taskQueryFrom } from "../tasks/query-params";
import { awaitingSignOff, buildWorkload, thisWeek } from "./model";
import { buildMonthlyReport, isMonth, monthRange, reportSheets, shiftMonth } from "./report";

const ctx: FilterContext = { today: isoDate("2026-11-18"), dueSoonDays: 14, noUpdateDays: 14, month: "2026-11" }; // a Wednesday
let n = 0;
const task = (p: Partial<TaskRow>): TaskRow => ({
  id: `t${++n}`, client_id: "c", client_name: "Client", client_status: "active", service_id: "s", service_code: "VAT-2.4", service_name: "VAT return",
  tax: "VAT", tracker_code: "return", stages: ["Data", "Received", "Prepared", "Reviewed", "Client OK", "Filed"], expected_days: null, warn_day: null, escalate_day: null,
  stage: "Data", status: "open", assignee_id: "p1", assignee_name: "Priya", reviewer_id: null, period_label: null, period_end: null, legal_deadline: null,
  legal_deadline_source: "none", legal_deadline_rule_key: null, started_at: "2026-11-01", last_update_at: "2026-11-17T08:00:00Z", fta_query_reply_by: null,
  filed_at: null, closed_at: null, unbilled_fils: 0, ...p,
});

describe("workload per person", () => {
  const people = [
    { id: "p1", full_name: "Priya Nair", role: "staff" as const, active: true },
    { id: "p2", full_name: "Yousef Saleh", role: "staff" as const, active: true },
    { id: "h", full_name: "Hamza Qureshi", role: "head" as const, active: true },
  ];
  const rows = [
    task({ legal_deadline: "2026-11-20" }), // due this week (Fri)
    task({ legal_deadline: "2026-11-22" }), // due this week (Sun)
    task({ legal_deadline: "2026-11-23" }), // next week
    task({ legal_deadline: "2026-11-10" }), // overdue
    task({ status: "waiting_on_client" }),
    task({ status: "done", filed_at: "2026-11-05T06:00:00Z" }),
    task({ assignee_id: "p2", status: "with_fta" }),
    task({ assignee_id: null, legal_deadline: "2026-11-19" }),
  ];

  it("counts open, due this week, overdue, waiting on client and filed this month", () => {
    const w = buildWorkload(rows, people, ctx);
    expect(w.map((r) => r.name)).toEqual(["Priya Nair", "Yousef Saleh", "Not assigned"]); // the Head has no work
    expect(w[0]).toMatchObject({ open: { count: 5 }, dueThisWeek: { count: 2 }, overdue: { count: 1 }, waitingOnClient: { count: 1 }, filedThisMonth: { count: 1 } });
    expect(w[2]).toMatchObject({ open: { count: 1 }, dueThisWeek: { count: 1 } });
  });

  it("links each number to the task list showing exactly those tasks", () => {
    const w = buildWorkload(rows, people, ctx);
    expect(w[0]?.dueThisWeek.href).toBe("/tasks?filter=open&assignee=p1&due_from=2026-11-18&due_to=2026-11-22");
    expect(w[0]?.overdue.href).toBe("/tasks?filter=overdue&assignee=p1");
    // "Not assigned" opens the tasks nobody has, not everyone's
    expect(w[2]?.open.href).toBe("/tasks?filter=open&assignee=none");
    expect(w[2]?.dueThisWeek.href).toBe("/tasks?filter=open&assignee=none&due_from=2026-11-18&due_to=2026-11-22");
    // read back from the address the way the task list does, it shows exactly that many
    const none = w[2];
    for (const cell of none ? [none.open, none.dueThisWeek, none.overdue, none.waitingOnClient, none.filedThisMonth] : []) {
      const { query } = taskQueryFrom(Object.fromEntries(new URL(cell.href, "http://x").searchParams));
      expect(applyTaskQuery(rows, query, ctx).length, cell.href).toBe(cell.count);
    }
  });

  it("a week runs to Sunday", () => {
    expect(thisWeek(isoDate("2026-11-22"))).toEqual({ from: "2026-11-22", to: "2026-11-22" });
    expect(thisWeek(isoDate("2026-11-23"))).toEqual({ from: "2026-11-23", to: "2026-11-29" });
  });

  it("filings waiting for sign-off: ready for review, not signed off, not filed", () => {
    expect(awaitingSignOff({ ...task({ stage: "Reviewed" }), reviewer_signed_off_at: null })).toBe(true);
    expect(awaitingSignOff({ ...task({ stage: "Reviewed" }), reviewer_signed_off_at: "2026-11-10T00:00:00Z" })).toBe(false);
    expect(awaitingSignOff({ ...task({ stage: "Data" }), reviewer_signed_off_at: null })).toBe(false);
    expect(awaitingSignOff({ ...task({ stage: "Submitted", tracker_code: "registration" }), reviewer_signed_off_at: null })).toBe(false);
  });
});

describe("monthly report", () => {
  const names = new Map([["p1", "Priya Nair"], ["p2", "Yousef Saleh"]]);
  const r = buildMonthlyReport({
    month: "2026-11",
    names,
    filed: [
      { filed_at: "2026-11-03T10:00:00Z", assignee_id: "p1", tax: "VAT" },
      { filed_at: "2026-11-20T10:00:00Z", assignee_id: "p1", tax: "CT" },
      { filed_at: "2026-11-30T21:00:00Z", assignee_id: "p2", tax: "VAT" }, // 1 Dec in Dubai: next month
      { filed_at: "2026-10-31T21:00:00Z", assignee_id: "p2", tax: "VAT" }, // 1 Nov in Dubai: this month
    ],
    invoices: [
      { invoice_no: "FA-INV-2026-0002", client_name: "B", issued_at: "2026-11-15", amount_fils: 500_000, vat_fils: 25_000, total_fils: 525_000 },
      { invoice_no: "FA-INV-2026-0001", client_name: "A", issued_at: "2026-11-01", amount_fils: 1_000_000, vat_fils: 50_000, total_fils: 1_050_000 },
      { invoice_no: "FA-INV-2026-0003", client_name: "C", issued_at: "2026-12-01", amount_fils: 9, vat_fils: 0, total_fils: 9 },
      { invoice_no: null, client_name: "D", issued_at: null, amount_fils: 7, vat_fils: 0, total_fils: 7 },
    ],
    creditNotes: [{ credit_note_no: "FA-CN-2026-0001", issued_at: "2026-11-20", amount_fils: 100_000, vat_fils: 5_000, total_fils: 105_000 }],
    payments: [
      { paid_at: "2026-11-28", amount_fils: 525_000, client_name: "B", invoice_no: "FA-INV-2026-0002" },
      { paid_at: "2026-10-28", amount_fils: 1, client_name: "Z", invoice_no: null },
    ],
  });

  it("counts filings per person and per tax, by the Dubai date", () => {
    expect(r.filedTotal).toBe(3);
    expect(r.filedByTax).toMatchObject({ CT: 1, VAT: 2 });
    expect(r.filedByPerson).toEqual([
      { name: "Priya Nair", byTax: { CT: 1, VAT: 1, TP: 0, EINV: 0, P2: 0 }, total: 2 },
      { name: "Yousef Saleh", byTax: { CT: 0, VAT: 1, TP: 0, EINV: 0, P2: 0 }, total: 1 },
    ]);
  });

  it("adds up revenue invoiced (less credit notes) and received in the month", () => {
    expect(r.invoiced).toEqual({ count: 2, amountFils: 1_500_000, vatFils: 75_000, totalFils: 1_575_000 });
    expect(r.netInvoicedFils).toBe(1_400_000);
    expect(r.received).toEqual({ count: 1, totalFils: 525_000 });
    expect(r.invoiceList.map((i) => i.invoice_no)).toEqual(["FA-INV-2026-0001", "FA-INV-2026-0002"]);
  });

  it("exports to Excel sheets", () => {
    expect(reportSheets(r).map((s) => s.name)).toEqual(["Summary", "Filed per person", "Invoices", "Payments"]);
  });

  it("month helpers", () => {
    expect(isMonth("2026-11")).toBe(true);
    expect(isMonth("2026-13")).toBe(false);
    expect(monthRange("2028-02")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(r.label).toBe("November 2026");
  });
});

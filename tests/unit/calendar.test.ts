import { describe, expect, it } from "vitest";
import { buildEvents, monthGrid, reminderLabel, weekStart } from "@/lib/calendar";
import { isoDate } from "@/lib/tax-rules/dates";

describe("calendar", () => {
  it("colours events by kind and sorts them", () => {
    const events = buildEvents(
      {
        tasks: [
          { id: "t1", client_name: "A", service_name: "VAT return", legal_deadline: "2026-11-28", fta_query_reply_by: null, expected_end: "2026-11-28", open: true },
          { id: "t2", client_name: "B", service_name: "Registration", legal_deadline: "2026-12-05", fta_query_reply_by: "2026-11-25", expected_end: "2026-11-30", open: true },
          { id: "t3", client_name: "C", service_name: "Done", legal_deadline: "2026-11-27", fta_query_reply_by: null, expected_end: null, open: false },
        ],
        clients: [{ id: "c1", legal_name: "A", trade_license_expiry: "2026-11-25", emirates_id_expiry: null, passport_expiry: null }],
        invoices: [{ id: "i1", client_name: "A", invoice_no: "FA-INV-2026-0001", due_at: "2026-11-26", open: true }],
      },
      isoDate("2026-11-01"),
      isoDate("2026-11-30"),
    );
    expect(events.map((e) => `${e.date} ${e.kind}`)).toEqual([
      "2026-11-25 government",
      "2026-11-25 client",
      "2026-11-26 reminder",
      "2026-11-28 government",
      "2026-11-30 internal",
    ]);
  });
  it("shows the reminders the daily job sent in grey, in plain words, linked to the task, invoice or client", () => {
    const events = buildEvents(
      {
        tasks: [],
        clients: [],
        invoices: [],
        reminders: [
          { id: "r1", date: "2026-11-10", kind: "missing_docs_day_7", audience: "client", task_id: "t1", client_id: "c1", invoice_id: null, client_name: "Al Noor" },
          { id: "r2", date: "2026-11-11", kind: "deadline_in_1", audience: "staff", task_id: "t2", client_id: null, invoice_id: null, client_name: "Desert Star" },
          { id: "r3", date: "2026-11-12", kind: "licence_renewal", audience: "client", task_id: null, client_id: "c3", invoice_id: null, client_name: "Harbourline" },
          { id: "r4", date: "2026-11-13", kind: "invoice_overdue_30", audience: "client", task_id: null, client_id: "c4", invoice_id: "i4", client_name: "Gulf" },
          { id: "r5", date: "2026-12-13", kind: "overdue", audience: "head", task_id: "t5", client_id: null, invoice_id: null, client_name: "Later" },
        ],
      },
      isoDate("2026-11-01"),
      isoDate("2026-11-30"),
    );
    expect(events.map((e) => [e.kind, e.title, e.href])).toEqual([
      ["reminder", "Documents reminder (day 7): Al Noor", "/tasks/t1"],
      ["reminder", "Deadline in 1 day: Desert Star", "/tasks/t2"],
      ["reminder", "Licence renewal: Harbourline", "/clients/c3"],
      ["reminder", "Invoice 30 days overdue: Gulf", "/payments/i4"],
    ]);
    expect(reminderLabel("deadline_in_14")).toBe("Deadline in 14 days");
    expect(reminderLabel("fta_follow_up")).toBe("Check EmaraTax");
  });
  it("builds Monday-first weeks", () => {
    expect(weekStart(isoDate("2026-11-22"))).toBe("2026-11-16");
    const grid = monthGrid(isoDate("2026-11-22"));
    expect(grid[0]?.[0]).toBe("2026-10-26");
    expect(grid.at(-1)?.[6]).toBe("2026-12-06");
    expect(grid.length).toBe(6);
  });
});

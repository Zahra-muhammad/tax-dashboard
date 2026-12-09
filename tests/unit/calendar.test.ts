import { describe, expect, it } from "vitest";
import { buildDoneEvents, buildEvents, dayLabel, monthGrid, reminderLabel, weekStart } from "@/lib/calendar";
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
  it("lists finished work on the day it was finished (Dubai time), with how it went against the deadline", () => {
    const task = { client_name: "Al Noor", service_name: "VAT return", closed_at: null, legal_deadline: "2026-11-28" };
    const done = buildDoneEvents(
      {
        tasks: [
          // filed at 22:30 UTC on 24 Nov = 25 Nov in Dubai
          { ...task, id: "t1", status: "done", filed_at: "2026-11-24T22:30:00Z", last_update_at: "2026-11-26T08:00:00Z" },
          { ...task, id: "t2", status: "done", filed_at: "2026-11-28T06:00:00Z", last_update_at: "2026-11-28T06:00:00Z" },
          { ...task, id: "t3", status: "done", filed_at: "2026-11-30T06:00:00Z", last_update_at: "2026-11-30T06:00:00Z" },
          // advice: finished when closed; no deadline, so no note
          { ...task, id: "t4", service_name: "CT Advisory", status: "closed", filed_at: null, closed_at: "2026-11-10T09:00:00Z", last_update_at: "2026-11-12T09:00:00Z", legal_deadline: null },
          // a registration: no finishing date of its own, so its last update; that's
          // not exact, so no "before / after the deadline"
          { ...task, id: "t5", service_name: "CT Registration", status: "done", filed_at: null, last_update_at: "2026-11-05T09:00:00Z", legal_deadline: "2026-11-01" },
          // still open, or finished outside the dates on screen: left out
          { ...task, id: "t6", status: "open", filed_at: null, last_update_at: "2026-11-05T09:00:00Z" },
          { ...task, id: "t7", status: "done", filed_at: "2026-10-31T19:59:00Z", last_update_at: "2026-11-02T09:00:00Z" },
        ],
        payments: [
          { id: "p1", invoice_id: "i1", client_name: "Gulf", invoice_no: "FA-INV-2026-0004", amount_fils: 350000, paid_at: "2026-11-20" },
          { id: "p2", invoice_id: "i2", client_name: "Gulf", invoice_no: null, amount_fils: 50050, paid_at: "2026-12-01" },
        ],
      },
      isoDate("2026-11-01"),
      isoDate("2026-11-30"),
    );
    expect(done.map((d) => [d.date, d.kind, d.title, d.href, d.note, d.late])).toEqual([
      ["2026-11-05", "done", "CT Registration: Al Noor", "/tasks/t5", null, false],
      ["2026-11-10", "closed", "CT Advisory: Al Noor", "/tasks/t4", null, false],
      ["2026-11-20", "paid", "Payment: Gulf", "/payments/i1", "AED 3,500 · FA-INV-2026-0004", false],
      ["2026-11-25", "filed", "VAT return: Al Noor", "/tasks/t1", "3 days before the deadline", false],
      ["2026-11-28", "filed", "VAT return: Al Noor", "/tasks/t2", "On the deadline day", false],
      ["2026-11-30", "filed", "VAT return: Al Noor", "/tasks/t3", "2 days after the deadline", true],
    ]);
  });
  it("names days in plain words, with today, tomorrow and yesterday", () => {
    const today = isoDate("2026-12-09");
    expect(dayLabel(today, today)).toBe("Today · Wed 9 Dec");
    expect(dayLabel(isoDate("2026-12-10"), today)).toBe("Tomorrow · Thu 10 Dec");
    expect(dayLabel(isoDate("2026-12-08"), today)).toBe("Yesterday · Tue 8 Dec");
    expect(dayLabel(isoDate("2026-12-14"), today)).toBe("Mon 14 Dec");
    expect(dayLabel(isoDate("2027-01-01"), today)).toBe("Fri 1 Jan 2027");
  });
  it("splits each event into what it is and who it's for, and says where it came from", () => {
    const events = buildEvents(
      {
        tasks: [{ id: "t1", client_name: "Al Noor", service_name: "VAT return", legal_deadline: "2026-11-28", fta_query_reply_by: "2026-11-20", expected_end: "2026-11-25", open: true }],
        clients: [{ id: "c1", legal_name: "Gulf", trade_license_expiry: null, emirates_id_expiry: "2026-11-10", passport_expiry: null }],
        invoices: [{ id: "i1", client_name: "Gulf", invoice_no: null, due_at: "2026-11-12", open: true }],
      },
      isoDate("2026-11-01"),
      isoDate("2026-11-30"),
    );
    expect(events.map((e) => [e.source, e.what, e.who, e.title])).toEqual([
      ["expiry", "Emirates ID expires", "Gulf", "Emirates ID expires: Gulf"],
      ["invoice", "Invoice due", "Gulf", "Invoice due: Gulf"],
      ["fta", "FTA query reply", "Al Noor", "FTA query reply: Al Noor"],
      ["target", "Target: VAT return", "Al Noor", "Target: VAT return, Al Noor"],
      ["task", "VAT return", "Al Noor", "VAT return: Al Noor"],
    ]);
  });
  it("builds Monday-first weeks", () => {
    expect(weekStart(isoDate("2026-11-22"))).toBe("2026-11-16");
    const grid = monthGrid(isoDate("2026-11-22"));
    expect(grid[0]?.[0]).toBe("2026-10-26");
    expect(grid.at(-1)?.[6]).toBe("2026-12-06");
    expect(grid.length).toBe(6);
  });
});

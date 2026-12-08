import { describe, expect, it } from "vitest";
import { isoDate } from "../tax-rules/dates";
import { applyTaskQuery, matchesFilter, type FilterContext, type TaskRow } from "./model";

const ctx: FilterContext = { today: isoDate("2026-11-21"), dueSoonDays: 14, noUpdateDays: 14, month: "2026-11" };

function task(p: Partial<TaskRow>): TaskRow {
  return {
    id: "t",
    client_id: "c",
    client_name: "Al Noor Trading LLC",
    client_status: "active",
    service_id: "s",
    service_code: "CT-1.4",
    service_name: "CT Return",
    tax: "CT",
    tracker_code: "return",
    stages: ["Data", "Received", "Prepared", "Reviewed", "Client OK", "Filed"],
    expected_days: null,
    warn_day: null,
    escalate_day: null,
    stage: "Data",
    status: "open",
    assignee_id: "u1",
    assignee_name: "Priya",
    reviewer_id: null,
    period_label: null,
    period_end: null,
    legal_deadline: null,
    legal_deadline_source: "none",
    legal_deadline_rule_key: null,
    started_at: "2026-11-01",
    last_update_at: "2026-11-20T10:00:00Z",
    fta_query_reply_by: null,
    filed_at: null,
    closed_at: null,
    unbilled_fils: 0,
    ...p,
  };
}

describe("task filters (shared by lists and dashboard counts)", () => {
  it("overdue and due soon", () => {
    expect(matchesFilter(task({ legal_deadline: "2026-11-20" }), "overdue", ctx)).toBe(true);
    expect(matchesFilter(task({ legal_deadline: "2026-11-20", status: "done" }), "overdue", ctx)).toBe(false);
    expect(matchesFilter(task({ legal_deadline: "2026-11-21" }), "due_soon", ctx)).toBe(true);
    expect(matchesFilter(task({ legal_deadline: "2026-12-05" }), "due_soon", ctx)).toBe(true);
    expect(matchesFilter(task({ legal_deadline: "2026-12-06" }), "due_soon", ctx)).toBe(false);
  });
  it("past expected time (Day 131 of ~120)", () => {
    expect(matchesFilter(task({ expected_days: 120, started_at: "2026-07-13" }), "past_expected", ctx)).toBe(true);
    expect(matchesFilter(task({ expected_days: 120, started_at: "2026-07-24" }), "past_expected", ctx)).toBe(false);
  });
  it("no update in 14 days uses the Dubai date", () => {
    expect(matchesFilter(task({ last_update_at: "2026-11-07T08:00:00Z" }), "no_update", ctx)).toBe(true);
    expect(matchesFilter(task({ last_update_at: "2026-11-07T20:30:00Z" }), "no_update", ctx)).toBe(false); // already 8 Nov in Dubai
  });
  it("client not responding, FTA query, done but not billed, filed this month", () => {
    expect(matchesFilter(task({ client_status: "not_responding" }), "client_not_responding", ctx)).toBe(true);
    expect(matchesFilter(task({ fta_query_reply_by: "2026-11-25" }), "fta_query", ctx)).toBe(true);
    expect(matchesFilter(task({ status: "done", unbilled_fils: 500_000 }), "done_unbilled", ctx)).toBe(true);
    expect(matchesFilter(task({ status: "done", unbilled_fils: 0 }), "done_unbilled", ctx)).toBe(false);
    expect(matchesFilter(task({ filed_at: "2026-11-03T09:00:00Z" }), "filed_this_month", ctx)).toBe(true);
    expect(matchesFilter(task({ filed_at: "2026-10-31T21:00:00Z" }), "filed_this_month", ctx)).toBe(true); // 1 Nov in Dubai
  });
  it("sorts the most urgent first and applies the extra filters", () => {
    const rows = [
      task({ id: "a", legal_deadline: "2026-12-30", tax: "VAT" }),
      task({ id: "b", legal_deadline: "2026-11-25" }),
      task({ id: "c", legal_deadline: null }),
    ];
    expect(applyTaskQuery(rows, { filter: "open" }, ctx).map((t) => t.id)).toEqual(["b", "a", "c"]);
    expect(applyTaskQuery(rows, { filter: "open", tax: "VAT" }, ctx).map((t) => t.id)).toEqual(["a"]);
    expect(applyTaskQuery(rows, { filter: "open", dueTo: "2026-12-01" }, ctx).map((t) => t.id)).toEqual(["b"]);
  });
});

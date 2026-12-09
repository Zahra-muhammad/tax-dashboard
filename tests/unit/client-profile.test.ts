import { describe, expect, it } from "vitest";
import { calcFigures, groupCalculations, type CalcRow } from "@/lib/clients/calculations";
import { clientServices, daysText, type ServiceTask } from "@/lib/clients/services";
import { isoDate } from "@/lib/tax-rules/dates";

const today = isoDate("2026-12-09");
const RETURN = ["Data requested", "Data received", "Prepared", "Reviewed", "Client OK", "Filed"];

function task(over: Partial<ServiceTask>): ServiceTask {
  return {
    id: "t",
    serviceId: "vat-ret",
    code: "VAT-2.4",
    name: "VAT return",
    tax: "VAT",
    stages: RETURN,
    stage: "Prepared",
    status: "open",
    periodLabel: "Q3 2026",
    legalDeadline: "2027-01-28",
    finishedAt: null,
    createdAt: "2026-10-01T08:00:00Z",
    assignee: "Priya",
    ...over,
  };
}

describe("client profile: one status per service", () => {
  it("gives every service the client has one status, from its most pressing work", () => {
    const list = clientServices(
      [
        // VAT returns: Q2 done, Q3 open (its deadline is the soonest open one)
        task({ id: "q2", periodLabel: "Q2 2026", status: "done", stage: "Filed", legalDeadline: "2026-10-28", finishedAt: "2026-10-20T10:00:00Z", createdAt: "2026-07-01T08:00:00Z" }),
        task({ id: "q3", periodLabel: "Q3 2026", legalDeadline: "2026-12-20" }),
        // CT registration, finished
        task({ id: "reg", serviceId: "ct-reg", code: "CT-1.1", name: "CT registration", tax: "CT", stages: ["Started", "Submitted", "TRN received"], stage: "TRN received", status: "closed", periodLabel: null, legalDeadline: null, finishedAt: "2026-05-02T09:00:00Z" }),
        // CT return, overdue
        task({ id: "ct", serviceId: "ct-ret", code: "CT-1.4", name: "Corporate Tax return", tax: "CT", stage: "Data requested", periodLabel: "FY 2025", legalDeadline: "2026-09-30" }),
        // TP, waiting on the client
        task({ id: "tp", serviceId: "tp", code: "TP-3.1", name: "TP Benchmarking Report", tax: "TP", stages: ["Scoping", "Drafting", "Delivered"], stage: "Scoping", status: "waiting_on_client", legalDeadline: null }),
      ],
      [{ serviceId: "vat-ret", frequency: "quarterly", nextRun: "2027-01-01" }],
      today,
    );

    expect(list.map((s) => [s.code, s.state])).toEqual([
      // CT first (overdue before done), then VAT, then TP
      ["CT-1.4", "overdue"],
      ["CT-1.1", "done"],
      ["VAT-2.4", "due_soon"],
      ["TP-3.1", "waiting_on_client"],
    ]);

    const vat = list.find((s) => s.code === "VAT-2.4");
    expect(vat?.task).toMatchObject({ id: "q3", period: "Q3 2026", step: 3, steps: 6, daysLeft: 11, assignee: "Priya" });
    expect(vat).toMatchObject({ open: 1, done: 1, repeats: "Every quarter", label: "Due soon" });

    const reg = list.find((s) => s.code === "CT-1.1");
    expect(reg?.task).toMatchObject({ id: "reg", step: 3, steps: 3, finishedAt: "2026-05-02T09:00:00Z", daysLeft: null });
    expect(list.find((s) => s.code === "CT-1.4")?.task.daysLeft).toBe(-70);
  });

  it("an open task far from its deadline is just in progress; with the FTA says so", () => {
    const [far] = clientServices([task({ legalDeadline: "2027-03-01" })], [], today);
    expect(far?.state).toBe("in_progress");
    const [fta] = clientServices([task({ status: "with_fta", legalDeadline: "2027-03-01" })], [], today);
    expect(fta?.state).toBe("with_fta");
    expect(clientServices([], [], today)).toEqual([]);
  });

  it("says how far away a deadline is", () => {
    expect(daysText(0)).toBe("due today");
    expect(daysText(1)).toBe("due tomorrow");
    expect(daysText(12)).toBe("in 12 days");
    expect(daysText(-1)).toBe("1 day late");
    expect(daysText(-30)).toBe("30 days late");
  });
});

describe("client profile: calculations", () => {
  const row = (over: Partial<CalcRow>): CalcRow => ({
    id: "c",
    taskId: "ct-task",
    type: "ct",
    version: 1,
    status: "draft",
    savedAt: "2026-12-01T10:00:00Z",
    preparedBy: "Priya",
    reviewedBy: null,
    reviewedAt: null,
    reviewComment: null,
    figures: [],
    documentIds: [],
    task: { period: "FY 2025", filed: false, service: "Corporate Tax return", tax: "CT" },
    ...over,
  });

  it("reads the tax figure from a saved result", () => {
    expect(calcFigures({ ct: { taxAed: 12345.678 }, vat: null })).toEqual([{ label: "Corporate tax payable", fils: 1234568 }]);
    expect(calcFigures({ ct: null, vat: { payableAed: -500.5 } })).toEqual([{ label: "VAT refundable", fils: 50050 }]);
    expect(calcFigures({ ct: { taxAed: 0 }, vat: { payableAed: 10 } }).map((f) => f.label)).toEqual(["Corporate tax payable", "VAT payable"]);
    expect(calcFigures(null)).toEqual([]);
    expect(calcFigures({ ct: { taxAed: "lots" } })).toEqual([]);
  });

  it("groups versions by return, newest work first, latest version on top", () => {
    const groups = groupCalculations([
      row({ id: "ct1", version: 1, status: "superseded", savedAt: "2026-11-01T10:00:00Z" }),
      row({ id: "ct2", version: 2, status: "approved", savedAt: "2026-11-20T10:00:00Z" }),
      row({ id: "vat1", taskId: "vat-task", type: "vat", version: 1, savedAt: "2026-12-05T10:00:00Z", task: { period: "Q3 2026", filed: false, service: "VAT return", tax: "VAT" } }),
    ]);
    expect(groups.map((g) => [g.title, g.latest.id, g.earlier.map((e) => e.id)])).toEqual([
      ["VAT return · Q3 2026", "vat1", []],
      ["Corporate Tax return · FY 2025", "ct2", ["ct1"]],
    ]);
  });
});

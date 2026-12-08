import { describe, expect, it } from "vitest";
import { firstTimeTrue, nextDeadline, onboardingSteps, sortActivity, waitingSummary, whatChanged, type AuditEntry, type OpenWork } from "../../lib/clients/overview";
import { isoDate } from "../../lib/tax-rules/dates";

const TODAY = isoDate("2026-11-26");
const created: AuditEntry = { at: "2026-09-01T08:00:00Z", action: "create", entity: "clients", user_name: "Priya Nair", before: null, after: { status: "onboarding", ct_trn: null, vat_trn: null } };
const gotTrn: AuditEntry = { at: "2026-10-05T09:30:00Z", action: "update", entity: "clients", user_name: "Priya Nair", before: { ct_trn: null }, after: { ct_trn: "101200000000001" } };
const wentActive: AuditEntry = { at: "2026-10-20T10:00:00Z", action: "update", entity: "clients", user_name: "Hamza Qureshi", before: { status: "onboarding" }, after: { status: "active" } };

describe("onboarding timeline (from real records)", () => {
  it("a client part-way through: proposal accepted, 3 of 5 documents, no TRN → 'Documents received' is the current step", () => {
    const steps = onboardingSteps({
      proposalAcceptedAt: "2026-09-02T12:00:00Z",
      firstWorkDocs: { required: 5, received: 3, lastReceivedAt: "2026-09-10T10:00:00Z" },
      hasTrn: false,
      status: "onboarding",
      audit: [created],
    });
    expect(steps.map((s) => [s.key, s.done, s.current])).toEqual([
      ["proposal", true, false],
      ["documents", false, true],
      ["registered", false, false],
      ["active", false, false],
    ]);
    expect(steps[1]?.note).toBe("3 of 5 required items");
  });

  it("a fully onboarded client: every step ticked, dated from the proposal, the checklist and the audit log", () => {
    const steps = onboardingSteps({
      proposalAcceptedAt: "2026-09-02T12:00:00Z",
      firstWorkDocs: { required: 2, received: 2, lastReceivedAt: "2026-09-15T10:00:00Z" },
      hasTrn: true,
      status: "active",
      audit: [wentActive, created, gotTrn],
    });
    expect(steps.every((s) => s.done && !s.current)).toBe(true);
    expect(steps.map((s) => s.at)).toEqual(["2026-09-02T12:00:00Z", "2026-09-15T10:00:00Z", "2026-10-05T09:30:00Z", "2026-10-20T10:00:00Z"]);
  });

  it("an existing client that arrived already registered: the TRN step is done even before a proposal", () => {
    const steps = onboardingSteps({
      proposalAcceptedAt: null,
      firstWorkDocs: null,
      hasTrn: true,
      status: "active",
      audit: [{ ...created, after: { status: "active", ct_trn: "101200000000009" } }],
    });
    expect(steps.map((s) => s.done)).toEqual([false, false, true, true]);
    expect(steps[0]?.current).toBe(true);
    expect(steps[2]?.at).toBe(created.at);
  });

  it("finds the first time a field became true, ignoring later changes", () => {
    const later: AuditEntry = { ...gotTrn, at: "2026-11-01T00:00:00Z", before: { ct_trn: "101200000000001" }, after: { ct_trn: "101200000000002" } };
    expect(firstTimeTrue([later, gotTrn, created], ["ct_trn", "vat_trn"], (v) => Boolean(v))).toBe(gotTrn.at);
  });
});

const work = (over: Partial<OpenWork>): OpenWork => ({ id: "t1", service: "VAT return", status: "open", started_at: "2026-11-16", last_update_at: "2026-11-16T08:00:00Z", fta_query_reply_by: null, missing: [], ...over });

describe("what we're waiting for, in plain words", () => {
  it("documents from the client: who, what and for how many days", () => {
    const s = waitingSummary("Al Noor Trading LLC", [work({ missing: ["Sales register", "Purchase register"] })], TODAY);
    expect(s.headline.who).toBe("client");
    expect(s.headline.text).toBe("Waiting for Al Noor Trading LLC to send 2 items for VAT return (Sales register; Purchase register), for 10 days.");
    expect(s.headline.tone).toBe("amber");
  });

  it("turns red once the wait passes the 'not responding' days", () => {
    expect(waitingSummary("X", [work({ started_at: "2026-11-01", missing: ["Trial balance"] })], TODAY).headline.tone).toBe("red");
  });

  it("an FTA query we must answer comes first, before documents", () => {
    const s = waitingSummary("X", [work({ missing: ["A"] }), work({ id: "t2", service: "CT registration", fta_query_reply_by: "2026-11-30" })], TODAY);
    expect(s.headline.text).toBe("We must answer an FTA query on CT registration within 4 days.");
    expect(s.others).toHaveLength(1);
  });

  it("work sitting with the FTA", () => {
    const s = waitingSummary("X", [work({ status: "with_fta", last_update_at: "2026-11-06T09:00:00Z" })], TODAY);
    expect(s.headline).toMatchObject({ who: "fta", text: "Waiting for the FTA on VAT return, for 20 days.", tone: "blue" });
  });

  it("nothing waiting, and no work at all", () => {
    expect(waitingSummary("X", [work({})], TODAY).headline.tone).toBe("green");
    expect(waitingSummary("X", [], TODAY).headline.text).toBe("No open work for X.");
  });
});

describe("next legal deadline", () => {
  it("is the earliest one, with a countdown (negative = overdue)", () => {
    expect(
      nextDeadline(
        [
          { id: "a", service: "CT return", legal_deadline: "2026-12-31" },
          { id: "b", service: "VAT return", legal_deadline: "2026-11-28" },
          { id: "c", service: "Advice", legal_deadline: null },
        ],
        TODAY,
      ),
    ).toEqual({ taskId: "b", date: "2026-11-28", days: 2, service: "VAT return" });
    expect(nextDeadline([], TODAY)).toBeNull();
  });
});

describe("what changed", () => {
  it("shows old → new per field, newest first, and who did it", () => {
    const rows: AuditEntry[] = [gotTrn, wentActive, created];
    const c = whatChanged(rows);
    expect(c.map((e) => e.who)).toEqual(["Hamza Qureshi", "Priya Nair"]);
    expect(c[0]?.changes).toEqual([{ field: "status", label: "Status", before: "onboarding", after: "active" }]);
    expect(c[1]?.changes[0]).toMatchObject({ label: "CT TRN", before: "empty", after: "101200000000001" });
  });

  it("never shows a full Emirates ID or passport number, even if the log held one", () => {
    const leak: AuditEntry = {
      at: "2026-11-20T08:00:00Z",
      action: "update",
      entity: "client_identity",
      user_name: "Priya Nair",
      before: { emirates_id_no: "784199012345671", passport_no: "N1234567" },
      after: { emirates_id_no: "784198811111112", passport_no: "P7654321" },
    };
    const text = JSON.stringify(whatChanged([leak]));
    expect(text).not.toMatch(/784199012345671|784198811111112|N1234567|P7654321/);
    expect(text).toContain("784-****-****-71");
    expect(text).toContain("******321");
  });

  it("skips noise such as updated_at and file paths", () => {
    const noisy: AuditEntry = { ...gotTrn, after: { updated_at: "x", file_path: "a/b.pdf" }, before: {} };
    expect(whatChanged([noisy])).toEqual([]);
  });
});

describe("activity", () => {
  it("is newest first, and one email isn't listed twice", () => {
    const items = sortActivity([
      { at: "2026-11-01T08:00:00Z", kind: "call", title: "Call", detail: null, href: null },
      { at: "2026-11-03T08:00:00Z", kind: "email", title: "Reminder", detail: null, href: null, key: "rem-1" },
      { at: "2026-11-03T08:00:01Z", kind: "email", title: "Reminder (outbox)", detail: null, href: null, key: "rem-1" },
      { at: "2026-11-02", kind: "document", title: "Document", detail: null, href: null },
    ]);
    expect(items.map((i) => i.title)).toEqual(["Reminder (outbox)", "Document", "Call"]);
  });
});

describe("'Documents received' (the definition agreed with FinApt)", () => {
  const base = { proposalAcceptedAt: null, hasTrn: false, status: "onboarding", audit: [] as AuditEntry[] };
  it("is not reached while the client has no task", () => {
    const docs = onboardingSteps({ ...base, firstWorkDocs: null })[1];
    expect(docs).toMatchObject({ done: false, note: "No task yet" });
  });
  it("needs every required item on the first task, and is dated by the last one to arrive", () => {
    expect(onboardingSteps({ ...base, firstWorkDocs: { required: 3, received: 2, lastReceivedAt: "2026-11-02T08:00:00Z" } })[1]?.done).toBe(false);
    const done = onboardingSteps({ ...base, firstWorkDocs: { required: 3, received: 3, lastReceivedAt: "2026-11-09T08:00:00Z" } })[1];
    expect(done).toMatchObject({ done: true, at: "2026-11-09T08:00:00Z" });
  });
});

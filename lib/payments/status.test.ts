import { describe, expect, it } from "vitest";
import { isoDate } from "../tax-rules/dates";
import { daysPastDue, raiseState, statusAfterPayments } from "./status";

const d = isoDate;
const today = d("2026-11-22");

describe('"Raise invoice" appears at the right moment', () => {
  it("waits for its trigger (no raise_from yet)", () => {
    expect(raiseState({ status: "to_raise", raise_from: null, trigger_event: "filed", date_of_supply: null }, today, 14)).toMatchObject({
      canRaise: false,
      waitingFor: "the work to be submitted",
    });
    expect(raiseState({ status: "to_raise", raise_from: null, trigger_event: "draft_sent", date_of_supply: null }, today, 14).waitingFor).toBe("the draft to go to the client");
  });
  it("a retainer invoice appears on its date, not before", () => {
    expect(raiseState({ status: "to_raise", raise_from: "2026-11-23", trigger_event: "retainer", date_of_supply: null }, today, 14).canRaise).toBe(false);
    expect(raiseState({ status: "to_raise", raise_from: "2026-11-22", trigger_event: "retainer", date_of_supply: null }, today, 14).canRaise).toBe(true);
  });
  it("shows how long it has waited and the last day to issue it (14 days from supply)", () => {
    expect(raiseState({ status: "to_raise", raise_from: "2026-11-10", trigger_event: "acceptance", date_of_supply: "2026-11-10" }, today, 14)).toEqual({
      canRaise: true,
      waitingFor: null,
      daysWaiting: 12,
      issueBy: "2026-11-24",
    });
  });
  it("never shows for raised or no-charge invoices", () => {
    expect(raiseState({ status: "raised", raise_from: "2026-11-01", trigger_event: "acceptance", date_of_supply: null }, today, 14).canRaise).toBe(false);
    expect(raiseState({ status: "no_charge", raise_from: "2026-11-01", trigger_event: "acceptance", date_of_supply: null }, today, 14).canRaise).toBe(false);
  });
});

describe("payment status", () => {
  it("a partial payment sets Partly paid; the rest sets Received", () => {
    expect(statusAfterPayments(525_000, 200_000, 0, d("2026-12-22"), today)).toBe("partly_paid");
    expect(statusAfterPayments(525_000, 525_000, 0, d("2026-12-22"), today)).toBe("received");
    expect(statusAfterPayments(525_000, 0, 0, d("2026-12-22"), today)).toBe("raised");
  });
  it("past the due date it is Overdue until fully paid; a credit note counts as paid", () => {
    expect(statusAfterPayments(525_000, 200_000, 0, d("2026-11-21"), today)).toBe("overdue");
    expect(statusAfterPayments(525_000, 400_000, 125_000, d("2026-11-21"), today)).toBe("received");
  });
  it("counts days past due", () => {
    expect(daysPastDue(d("2026-10-22"), today)).toBe(31);
    expect(daysPastDue(d("2026-12-01"), today)).toBe(0);
  });
});

/**
 * Invoices and payments, as pure functions.
 * A tax invoice must be issued within 14 days of the date of supply
 * (rule vat.tax_invoice.days_after_supply); anything "to raise" for more than
 * 10 days (setting invoice_to_raise_alert_days) goes on the slip board.
 */
import { addDays, daysBetween, isIsoDate, type IsoDate } from "../tax-rules/dates";

export const INVOICE_STATUS_LABELS: Record<string, string> = {
  to_raise: "To raise",
  raised: "Raised",
  partly_paid: "Partly paid",
  received: "Received",
  overdue: "Overdue",
  no_charge: "No charge",
};

export interface RaiseState {
  /** "Raise invoice" is shown */
  canRaise: boolean;
  /** why not (yet) */
  waitingFor: string | null;
  /** days since "Raise invoice" appeared */
  daysWaiting: number | null;
  /** last day to issue it within the legal window, if known */
  issueBy: IsoDate | null;
}

const WAITING: Record<string, string> = {
  acceptance: "the proposal to be accepted",
  filed: "the work to be submitted",
  closed: "the work to be completed",
  draft_sent: "the draft to go to the client",
  retainer: "the next retainer date",
  manual: "the date chosen for it",
};

/** When "Raise invoice" appears, based on the payment term's trigger. */
export function raiseState(inv: { status: string; raise_from: string | null; trigger_event: string; date_of_supply: string | null }, today: IsoDate, issueWithinDays: number | null): RaiseState {
  if (inv.status !== "to_raise") return { canRaise: false, waitingFor: null, daysWaiting: null, issueBy: null };
  if (!inv.raise_from || !isIsoDate(inv.raise_from) || inv.raise_from > today) {
    return { canRaise: false, waitingFor: WAITING[inv.trigger_event] ?? "its trigger", daysWaiting: null, issueBy: null };
  }
  const supply = inv.date_of_supply && isIsoDate(inv.date_of_supply) ? inv.date_of_supply : inv.raise_from;
  return {
    canRaise: true,
    waitingFor: null,
    daysWaiting: daysBetween(inv.raise_from, today),
    issueBy: issueWithinDays !== null ? addDays(supply, issueWithinDays) : null,
  };
}

/** The status an issued invoice should have, given what has been paid and credited. */
export function statusAfterPayments(totalFils: number, paidFils: number, creditedFils: number, dueAt: IsoDate, today: IsoDate): "received" | "overdue" | "partly_paid" | "raised" {
  if (paidFils + creditedFils >= totalFils) return "received";
  if (dueAt < today) return "overdue";
  if (paidFils > 0) return "partly_paid";
  return "raised";
}

/** Payment reminder thresholds reached (client at 7, 14 and 30 days past due; Head at 30+). */
export function daysPastDue(dueAt: IsoDate, today: IsoDate): number {
  return Math.max(0, daysBetween(dueAt, today));
}

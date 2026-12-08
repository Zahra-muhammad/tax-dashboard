/**
 * Decisions the daily job makes, as pure functions (easy to test).
 */
import { addDays, daysBetween, type IsoDate } from "../tax-rules/dates";
import { financialYearEnding, nextFinancialYear, nextVatPeriod, vatPeriodContaining, type Period, type VatFrequency } from "../tax-rules/periods";

/**
 * Thresholds reached but not yet recorded. All of them get recorded (so a
 * missed day never causes a late double reminder), but only the most urgent
 * one is actually sent.
 */
export function newThresholds(reached: number[], alreadyRecorded: Set<number>, mostUrgent: "max" | "min"): { record: number[]; send: number | null } {
  const record = reached.filter((r) => !alreadyRecorded.has(r));
  if (record.length === 0) return { record, send: null };
  return { record, send: mostUrgent === "max" ? Math.max(...record) : Math.min(...record) };
}

/** Client reminders for missing documents: day 3, 7 and 14 after the task started. */
export function clientDocThresholdsReached(startedAt: IsoDate, runDate: IsoDate, days: number[]): number[] {
  const elapsed = daysBetween(startedAt, runDate);
  return days.filter((d) => elapsed >= d);
}

/** Staff reminders 14, 7 and 1 days before a deadline (only while it hasn't passed). */
export function staffDeadlineThresholdsReached(deadline: IsoDate, runDate: IsoDate, days: number[]): number[] {
  const left = daysBetween(runDate, deadline);
  if (left < 0) return [];
  return days.filter((d) => left <= d);
}

/** Deregistration follow-up every N days while With FTA: which N-day block we're in (0 = none yet). */
export function followUpBucket(since: IsoDate, runDate: IsoDate, everyDays: number): number {
  return Math.floor(daysBetween(since, runDate) / everyDays);
}

export interface RecurrenceInput {
  frequency: "monthly" | "quarterly" | "yearly" | "every_14_days";
  nextRun: IsoDate;
  vatStartMonth: number | null;
}

/**
 * Repeating returns: the periods to create on `runDate`. A task is due the day
 * after its period ends (next_run). Catches up if the job missed some days.
 */
export function duePeriods(rec: RecurrenceInput, runDate: IsoDate, max = 24): { periods: Period[]; nextRun: IsoDate } {
  const periods: Period[] = [];
  let next = rec.nextRun;
  while (next <= runDate && periods.length < max) {
    const end = addDays(next, -1);
    let period: Period;
    let following: Period;
    if (rec.frequency === "yearly") {
      period = financialYearEnding(end);
      following = nextFinancialYear(end);
    } else if (rec.frequency === "monthly" || rec.frequency === "quarterly") {
      const freq: VatFrequency = rec.frequency;
      const start = rec.vatStartMonth ?? 1;
      period = vatPeriodContaining(end, freq, start);
      if (period.end !== end) period = { ...period, end }; // a misconfigured anchor still ends where the repeat says
      following = nextVatPeriod(end, freq, start);
    } else {
      break; // every_14_days repeats are follow-up reminders, not tasks
    }
    periods.push(period);
    next = addDays(following.end, 1);
  }
  return { periods, nextRun: next };
}

/**
 * A task's timeline: "Day X of ~Y" and how close the legal deadline is.
 * Pure function.
 *
 * Day X counts whole calendar days since the task started (so a deregistration
 * started 131 days ago is on "Day 131 of ~120"). Trackers can warn and
 * escalate on set days (TP benchmarking: warn on day 5, escalate on day 7).
 */
import { addDays, daysBetween, type IsoDate } from "./dates";

export type Tone = "grey" | "amber" | "red" | "green";

export interface TimelineInput {
  today: IsoDate;
  startedAt: IsoDate;
  expectedDays: number | null;
  warnDay: number | null;
  escalateDay: number | null;
  legalDeadline: IsoDate | null;
  finished: boolean;
}

export interface Timeline {
  day: number;
  /** "Day 131 of ~120" (or "Day 12" when there's no expected time) */
  dayLabel: string;
  dayTone: Tone;
  overExpected: boolean;
  expectedEnd: IsoDate | null;
  daysToDeadline: number | null;
  deadlineLabel: string | null;
  deadlineTone: Tone;
}

export function taskTimeline(t: TimelineInput): Timeline {
  const day = Math.max(0, daysBetween(t.startedAt, t.today));
  const expectedEnd = t.expectedDays ? addDays(t.startedAt, t.expectedDays) : null;
  const overExpected = t.expectedDays !== null && day > t.expectedDays;

  let dayTone: Tone = "grey";
  if (t.finished) dayTone = "green";
  else if ((t.escalateDay !== null && day >= t.escalateDay) || overExpected) dayTone = "red";
  else if (t.warnDay !== null && day >= t.warnDay) dayTone = "amber";

  const daysToDeadline = t.legalDeadline ? daysBetween(t.today, t.legalDeadline) : null;
  let deadlineLabel: string | null = null;
  let deadlineTone: Tone = "grey";
  if (daysToDeadline !== null && !t.finished) {
    if (daysToDeadline < 0) {
      deadlineLabel = `${-daysToDeadline} day${daysToDeadline === -1 ? "" : "s"} overdue`;
      deadlineTone = "red";
    } else if (daysToDeadline === 0) {
      deadlineLabel = "Due today";
      deadlineTone = "red";
    } else {
      deadlineLabel = `${daysToDeadline} day${daysToDeadline === 1 ? "" : "s"} left`;
      deadlineTone = daysToDeadline <= 14 ? "amber" : "grey";
    }
  }

  return {
    day,
    dayLabel: t.expectedDays ? `Day ${day} of ~${t.expectedDays}` : `Day ${day}`,
    dayTone,
    overExpected,
    expectedEnd,
    daysToDeadline,
    deadlineLabel,
    deadlineTone,
  };
}

/**
 * When a task is expected to be finished: a return by its legal deadline; any other tracker
 * after its expected number of days (none when the tracker has no expected time). Used by
 * "New task" and by the daily job's repeating tasks, so both agree.
 */
export function expectedEndFor(trackerCode: string, expectedDays: number | null, startedAt: IsoDate, legalDeadline: IsoDate | null): IsoDate | null {
  if (trackerCode === "return") return legalDeadline;
  return expectedDays ? addDays(startedAt, expectedDays) : null;
}

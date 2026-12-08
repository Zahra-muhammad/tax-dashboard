/**
 * Date maths for legal deadlines. Pure functions, no database, no time zones.
 *
 * Every date is a plain calendar date string "YYYY-MM-DD" (type IsoDate).
 * We never use JavaScript Date objects in local time for deadlines, because a
 * time-zone shift can silently move a date by one day. Internally we use UTC
 * midnight only to do the arithmetic.
 *
 * Plain-English rules (section 5A of the brief):
 *  - "Within N days OF an event": counting starts the day AFTER the event,
 *    so the deadline is event + N calendar days.
 *  - Business days are Monday to Friday, minus UAE public holidays.
 *    The weekend is Saturday and Sunday.
 *  - Month arithmetic is end-of-month aware: if the start date is the last day
 *    of its month, the answer is the last day of the target month.
 *    9 months after 31 March = 31 December; 9 months after 30 June = 31 March;
 *    3 months after 30 November = 28 (or 29) February.
 */

export type IsoDate = string & { readonly __brand: "IsoDate" };

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

/** ISO weekday numbers: 1 = Monday ... 6 = Saturday, 7 = Sunday. */
export type IsoWeekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;
export const UAE_WEEKEND: readonly IsoWeekday[] = [6, 7];

export function isIsoDate(value: string): value is IsoDate {
  const m = ISO_RE.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return mo >= 1 && mo <= 12 && d >= 1 && d <= daysInMonth(y, mo);
}

/** Validates and brands a "YYYY-MM-DD" string. Throws on anything else. */
export function isoDate(value: string): IsoDate {
  if (!isIsoDate(value)) throw new Error(`Not a valid date (YYYY-MM-DD): ${value}`);
  return value;
}

function parts(d: IsoDate): [number, number, number] {
  const m = ISO_RE.exec(d);
  if (!m) throw new Error(`Not a valid date: ${d}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function fromParts(y: number, m: number, d: number): IsoDate {
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}` as IsoDate;
}

function toUtcMs(d: IsoDate): number {
  const [y, m, day] = parts(d);
  return Date.UTC(y, m - 1, day);
}

function fromUtcMs(ms: number): IsoDate {
  const dt = new Date(ms);
  return fromParts(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

export function isLastDayOfMonth(d: IsoDate): boolean {
  const [y, m, day] = parts(d);
  return day === daysInMonth(y, m);
}

/** Calendar days: every day counts. Negative n goes back in time. */
export function addDays(d: IsoDate, n: number): IsoDate {
  if (!Number.isInteger(n)) throw new Error("addDays needs a whole number of days");
  return fromUtcMs(toUtcMs(d) + n * DAY_MS);
}

/**
 * Adds whole months, end-of-month aware (see the rules at the top of this file).
 * A day that doesn't exist in the target month is clamped to its last day
 * (30 January + 1 month = 28/29 February).
 */
export function addMonths(d: IsoDate, n: number): IsoDate {
  if (!Number.isInteger(n)) throw new Error("addMonths needs a whole number of months");
  const [y, m, day] = parts(d);
  const total = y * 12 + (m - 1) + n;
  const ty = Math.floor(total / 12);
  const tm = (total % 12) + 1;
  const last = daysInMonth(ty, tm);
  const td = isLastDayOfMonth(d) ? last : Math.min(day, last);
  return fromParts(ty, tm, td);
}

export function addYears(d: IsoDate, n: number): IsoDate {
  return addMonths(d, n * 12);
}

/** Whole days from a to b (positive when b is later). */
export function daysBetween(a: IsoDate, b: IsoDate): number {
  return Math.round((toUtcMs(b) - toUtcMs(a)) / DAY_MS);
}

export function compareDates(a: IsoDate, b: IsoDate): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function isoWeekday(d: IsoDate): IsoWeekday {
  const js = new Date(toUtcMs(d)).getUTCDay(); // 0 = Sunday
  return (js === 0 ? 7 : js) as IsoWeekday;
}

export interface WorkingCalendar {
  /** dates of UAE public holidays, "YYYY-MM-DD" */
  holidays: ReadonlySet<string>;
  /** ISO weekdays that are the weekend (UAE: Saturday 6, Sunday 7) */
  weekend: readonly IsoWeekday[];
}

export function isWorkingDay(d: IsoDate, cal: WorkingCalendar): boolean {
  return !cal.weekend.includes(isoWeekday(d)) && !cal.holidays.has(d);
}

/**
 * "Within N business days of an event": counting starts the day after the event;
 * each working day counts as one. Returns the date of the Nth working day.
 */
export function addBusinessDays(event: IsoDate, n: number, cal: WorkingCalendar): IsoDate {
  if (!Number.isInteger(n) || n < 0) throw new Error("addBusinessDays needs a whole number of days, 0 or more");
  if (cal.weekend.length >= 7) throw new Error("A week can't be all weekend");
  let d = event;
  let counted = 0;
  while (counted < n) {
    d = addDays(d, 1);
    if (isWorkingDay(d, cal)) counted += 1;
  }
  return d;
}

/** Today's date in Dubai (Asia/Dubai, UTC+4, no daylight saving). */
export function dubaiToday(now: Date = new Date()): IsoDate {
  // en-CA formats as YYYY-MM-DD
  const text = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dubai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  return isoDate(text);
}

/** "21 Nov 2026" for display. */
export function formatDate(d: IsoDate): string {
  const [y, m, day] = parts(d);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${day} ${months[m - 1]} ${y}`;
}

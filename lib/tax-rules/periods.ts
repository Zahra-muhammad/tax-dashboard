/**
 * Tax periods. Pure functions, no database.
 *
 * VAT: each client has its own FTA periods, monthly or quarterly. Quarterly
 * periods are fixed by the month they start in: start month 2 means
 * Feb–Apr, May–Jul, Aug–Oct, Nov–Jan.
 *
 * Corporate Tax: the tax period is the financial year, ending on the client's
 * year-end day (e.g. 31 December). A year end of 29 February means "the last
 * day of February" (28 or 29).
 */
import { addDays, addMonths, daysInMonth, isoDate, type IsoDate } from "./dates";

export type VatFrequency = "monthly" | "quarterly";

export interface Period {
  start: IsoDate;
  end: IsoDate;
  label: string;
}

const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n: number) => String(n).padStart(2, "0");

function monthEnd(year: number, month: number): IsoDate {
  return isoDate(`${year}-${pad(month)}-${pad(daysInMonth(year, month))}`);
}

function ym(d: IsoDate): [number, number] {
  return [Number(d.slice(0, 4)), Number(d.slice(5, 7))];
}

function vatLabel(start: IsoDate, end: IsoDate): string {
  const [sy, sm] = ym(start);
  const [ey, em] = ym(end);
  if (sy === ey && sm === em) return `${SHORT[em - 1]} ${ey}`;
  return sy === ey ? `${SHORT[sm - 1]}–${SHORT[em - 1]} ${ey}` : `${SHORT[sm - 1]} ${sy}–${SHORT[em - 1]} ${ey}`;
}

function isPeriodEndMonth(month: number, frequency: VatFrequency, startMonth: number): boolean {
  if (frequency === "monthly") return true;
  // quarters end 2, 5, 8 and 11 months after the start month
  return (((month - startMonth - 2) % 3) + 3) % 3 === 0;
}

/** The VAT period that contains `date`. */
export function vatPeriodContaining(date: IsoDate, frequency: VatFrequency, startMonth: number): Period {
  const len = frequency === "monthly" ? 1 : 3;
  let [y, m] = ym(date);
  for (let i = 0; i < 3; i++) {
    if (isPeriodEndMonth(m, frequency, startMonth)) break;
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  const end = monthEnd(y, m);
  const start = addDays(addMonths(end, -len), 1);
  return { start, end, label: vatLabel(start, end) };
}

/** The latest VAT period that has fully ended before `today`. */
export function lastEndedVatPeriod(today: IsoDate, frequency: VatFrequency, startMonth: number): Period {
  const current = vatPeriodContaining(today, frequency, startMonth);
  if (current.end < today) return current;
  return vatPeriodContaining(addDays(current.start, -1), frequency, startMonth);
}

/** The period straight after one that ends on `periodEnd`. */
export function nextVatPeriod(periodEnd: IsoDate, frequency: VatFrequency, startMonth: number): Period {
  return vatPeriodContaining(addDays(periodEnd, 1), frequency, startMonth);
}

/** The year-end date in a given calendar year (29 Feb clamps to 28 Feb in normal years). */
export function yearEndIn(year: number, month: number, day: number): IsoDate {
  return isoDate(`${year}-${pad(month)}-${pad(Math.min(day, daysInMonth(year, month)))}`);
}

/** The financial year that ended most recently before `today`. */
export function lastEndedFinancialYear(today: IsoDate, month: number, day: number): Period {
  const [y] = ym(today);
  let end = yearEndIn(y, month, day);
  if (end >= today) end = yearEndIn(y - 1, month, day);
  return financialYearEnding(end);
}

/** The financial year that ends on `end`. */
export function financialYearEnding(end: IsoDate): Period {
  const [ey, em] = ym(end);
  const prevEnd = yearEndIn(ey - 1, em, Number(end.slice(8, 10)) === daysInMonth(ey, em) ? 31 : Number(end.slice(8, 10)));
  const start = addDays(prevEnd, 1);
  const label = start.slice(0, 4) === end.slice(0, 4) ? `FY ${ey}` : `FY ${start.slice(0, 4)}/${String(ey).slice(2)}`;
  return { start, end, label };
}

export function nextFinancialYear(end: IsoDate): Period {
  const [ey, em] = ym(end);
  const day = Number(end.slice(8, 10)) === daysInMonth(ey, em) ? 31 : Number(end.slice(8, 10));
  return financialYearEnding(yearEndIn(ey + 1, em, day));
}

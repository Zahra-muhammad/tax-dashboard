/** Reading the loose date styles found in spreadsheets. Pure (no SheetJS), safe in the browser. */
import { isIsoDate, type IsoDate } from "../tax-rules/dates";
import type { Cell } from "./types";

const pad = (n: number) => String(n).padStart(2, "0");

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

/**
 * Reads the date styles found in the team's tracker, day first (UAE style):
 * 2026-09-30, 30/09/2026, 25/9/26, 13-2-2024, "Dec 24, 2025", "Jan 07, 2026."
 */
export function parseLooseDate(value: Cell): IsoDate | null {
  if (value === null || typeof value === "boolean") return null;
  const text = String(value).trim().replace(/\.$/, "").replace(/\\/g, "");
  if (isIsoDate(text)) return text;
  let m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(text);
  if (m) {
    const y = (m[3] ?? "").length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    const iso = `${y}-${pad(Number(m[2]))}-${pad(Number(m[1]))}`;
    return isIsoDate(iso) ? iso : null;
  }
  m = /^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})$/.exec(text);
  if (m) {
    const month = MONTHS[(m[1] ?? "").slice(0, 4).toLowerCase()] ?? MONTHS[(m[1] ?? "").slice(0, 3).toLowerCase()];
    if (!month) return null;
    const iso = `${m[3]}-${pad(month)}-${pad(Number(m[2]))}`;
    return isIsoDate(iso) ? iso : null;
  }
  return null;
}


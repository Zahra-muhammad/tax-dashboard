import { formatDate, isIsoDate } from "@/lib/tax-rules/dates";

/** "21 Nov 2026", or a dash when empty. */
export function fmtDate(value: string | null | undefined): string {
  if (!value) return "—";
  const d = value.slice(0, 10);
  return isIsoDate(d) ? formatDate(d) : "—";
}

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * "21 Nov 2026, 14:05" in Dubai time. Month names come from our own list, not the
 * browser's: newer browsers write "Sept" for September, and every date in the app
 * should read the same way ("24 Sep 2026").
 */
export function fmtDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dubai",
    day: "numeric",
    month: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  return `${Number(get("day"))} ${MONTHS_SHORT[Number(get("month")) - 1] ?? ""} ${get("year")}, ${get("hour")}:${get("minute")}`;
}

/** The Dubai calendar date of a timestamp. */
export function dubaiDateOf(timestamp: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dubai", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(timestamp));
}

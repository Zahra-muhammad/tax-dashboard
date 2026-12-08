/** Plain-English display of a tax rule's value ("9%", "AED 375,000", "20 business days"). */
import { formatAed } from "../money";
import { formatDate, isIsoDate } from "./dates";
import type { RuleUnit } from "./rules";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function plural(n: number, word: string): string {
  return `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;
}

export function formatBasisPoints(bp: number): string {
  const whole = Math.trunc(bp / 100);
  const rest = Math.abs(bp % 100);
  return rest === 0 ? `${whole}%` : `${whole}.${String(rest).padStart(2, "0").replace(/0$/, "")}%`;
}

export function formatRuleValue(value: string, unit: RuleUnit): string {
  switch (unit) {
    case "fils":
      return formatAed(Number(value));
    case "basis_points":
      return formatBasisPoints(Number(value));
    case "months":
      return plural(Number(value), "month");
    case "years":
      return plural(Number(value), "year");
    case "days":
      return plural(Number(value), "day");
    case "business_days":
      return plural(Number(value), "business day");
    case "count":
      return Number(value).toLocaleString("en-US");
    case "eur":
      return `EUR ${Number(value).toLocaleString("en-US")}`;
    case "boolean":
      return value === "true" ? "Yes" : "No";
    case "date":
      return isIsoDate(value) ? formatDate(value) : value;
    case "month_day": {
      const [m, d] = value.split("-").map(Number) as [number, number];
      return `${d} ${MONTHS[m - 1] ?? "?"}`;
    }
  }
}

/**
 * Turns what an Admin types for a new rule version into the stored value,
 * using the rule's unit. People type percentages and AED; we store basis
 * points and fils, without floating-point maths.
 */
import { parseAedToFils } from "../money";
import { isIsoDate } from "./dates";
import type { RuleUnit } from "./rules";

export function parseRuleInput(unit: RuleUnit, raw: string): string {
  const text = raw.trim().replace(/,/g, "");
  switch (unit) {
    case "fils": {
      const fils = parseAedToFils(text);
      if (fils === null || fils < 0) throw new Error("Enter an amount in AED, e.g. 375,000.");
      return String(fils);
    }
    case "basis_points": {
      // "9" or "9%" -> 900 ; "1.25" -> 125
      const m = /^(\d{1,3})(?:\.(\d{1,2}))?%?$/.exec(text);
      if (!m) throw new Error("Enter a percentage with up to 2 decimals, e.g. 9 or 1.25.");
      return String(Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0")));
    }
    case "months":
    case "years":
    case "days":
    case "business_days":
    case "count":
    case "eur":
      if (!/^\d+$/.test(text)) throw new Error("Enter a whole number.");
      return String(Number(text));
    case "date":
      if (!isIsoDate(text)) throw new Error("Enter a date as YYYY-MM-DD.");
      return text;
    case "month_day":
      if (!/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(text)) throw new Error("Enter MM-DD, e.g. 03-31.");
      return text;
    case "boolean":
      if (text !== "true" && text !== "false") throw new Error("Choose yes or no.");
      return text;
  }
}

/** How a unit should be typed, for the form hint. */
export function unitHint(unit: RuleUnit): string {
  return {
    fils: "Amount in AED, e.g. 375,000",
    basis_points: "Percentage, e.g. 9 or 1.25",
    months: "Number of months",
    years: "Number of years",
    days: "Number of calendar days",
    business_days: "Number of business days",
    count: "Whole number",
    eur: "Amount in EUR",
    date: "Date as YYYY-MM-DD",
    month_day: "Day of the year as MM-DD",
    boolean: "true or false",
  }[unit];
}

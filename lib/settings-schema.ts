/**
 * What each operational setting may contain. Every change an Admin makes is
 * checked against this on the server before it reaches the database.
 */
import { z } from "zod";
import { parseAedToFils } from "./money";

export type SettingKind = "boolean" | "int" | "int_list" | "fils" | "text" | "month_day" | "weekdays";

export const SETTING_KINDS: Record<string, SettingKind> = {
  shift_deadline_on_holiday: "boolean",
  weekend_days: "weekdays",
  holidays_reminder_month_day: "month_day",
  due_soon_days: "int",
  client_missing_docs_reminder_days: "int_list",
  staff_deadline_reminder_days: "int_list",
  no_update_alert_days: "int",
  client_silent_alert_days: "int",
  proposal_no_reply_days: "int",
  document_expiry_warning_days: "int",
  renewal_reminder_days_before: "int",
  threshold_warning_percent: "int",
  invoice_to_raise_alert_days: "int",
  invoice_overdue_client_reminder_days: "int_list",
  invoice_overdue_head_alert_days: "int",
  invoice_payment_days: "int",
  min_fee_for_approval_fils: "fils",
  proposal_validity_days: "int",
  proposal_signatory_name: "text",
  proposal_signatory_title: "text",
  // idle_logout_hours is not editable: the brief fixes the idle logout at 8 hours (lib/supabase/proxy.ts)
  signed_url_seconds: "int",
  login_max_attempts: "int",
  login_window_minutes: "int",
  company_name: "text",
  company_address: "text",
  company_trn: "text",
  company_email: "text",
  company_phone: "text",
  email_sender_name: "text",
  email_reply_to: "text",
  assistant_enabled: "boolean",
};

const positiveInt = z.coerce.number().int().min(0).max(100_000);
const WEEKDAYS = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"] as const;

export type SettingValue = boolean | number | number[] | string | string[] | null;

/** Turns what was typed in the form into the JSON value to store. Throws a readable error. */
export function parseSettingInput(key: string, raw: string): SettingValue {
  const kind = SETTING_KINDS[key];
  if (!kind) throw new Error("This setting can't be changed here.");
  const text = raw.trim();
  if (text === "" && kind !== "boolean") return null;

  switch (kind) {
    case "boolean":
      if (text !== "true" && text !== "false") throw new Error("Choose yes or no.");
      return text === "true";
    case "int":
      return positiveInt.parse(text);
    case "int_list": {
      const parts = text.split(/[,\s]+/).filter(Boolean);
      const list = parts.map((p) => positiveInt.parse(p));
      return [...new Set(list)].sort((a, b) => b - a);
    }
    case "fils": {
      const fils = parseAedToFils(text);
      if (fils === null || fils < 0) throw new Error("Enter an amount in AED, e.g. 1,000.");
      return fils;
    }
    case "month_day":
      if (!/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(text)) throw new Error("Use MM-DD, e.g. 12-01.");
      return text;
    case "weekdays": {
      const days = text.toUpperCase().split(/[,\s]+/).filter(Boolean);
      if (days.length === 0 || days.length > 6 || days.some((d) => !(WEEKDAYS as readonly string[]).includes(d))) {
        throw new Error("List weekend days like SAT, SUN.");
      }
      return [...new Set(days)];
    }
    case "text":
      if (text.length > 500) throw new Error("Keep it under 500 characters.");
      return text;
  }
}

/** The value shown in the form field. */
export function settingInputValue(key: string, value: unknown): string {
  const kind = SETTING_KINDS[key];
  if (value === null || value === undefined) return "";
  if (kind === "fils" && typeof value === "number") return (value / 100).toFixed(2).replace(/\.00$/, "");
  if (Array.isArray(value)) return value.join(", ");
  return String(value);
}

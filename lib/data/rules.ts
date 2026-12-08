import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { UAE_WEEKEND, isoDate, type IsoWeekday, type WorkingCalendar } from "@/lib/tax-rules/dates";
import type { ReferenceStatus, RuleUnit, TaxRule } from "@/lib/tax-rules/rules";
import { rowsOf } from "./must";

/** All tax rule versions, as plain data for the pure functions in lib/tax-rules. */
export async function loadTaxRules(supabase: SupabaseClient): Promise<TaxRule[]> {
  const { data, error } = await supabase
    .from("tax_rules")
    .select("id, key, name, value, unit, legal_reference, source_url, effective_from, effective_to, confirmed_by_tax_team, reference_status")
    .is("archived_at", null);
  if (error) throw error;
  return (data ?? []).map((r) => ({
    id: String(r.id),
    key: String(r.key),
    name: String(r.name),
    value: String(r.value),
    unit: r.unit as RuleUnit,
    legalReference: String(r.legal_reference),
    sourceUrl: r.source_url ? String(r.source_url) : null,
    effectiveFrom: isoDate(String(r.effective_from)),
    effectiveTo: r.effective_to ? isoDate(String(r.effective_to)) : null,
    confirmedByTaxTeam: r.confirmed_by_tax_team === true,
    referenceStatus: (["stated", "check_reference", "source_missing"].includes(String(r.reference_status)) ? r.reference_status : "stated") as ReferenceStatus,
  }));
}

const DAY: Record<string, IsoWeekday> = { MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6, SUN: 7 };

/** Public holidays + weekend (setting weekend_days) + shift_deadline_on_holiday. */
export async function loadCalendar(supabase: SupabaseClient): Promise<{ calendar: WorkingCalendar; shiftOnNonWorkingDay: boolean }> {
  const [hol, set] = await Promise.all([
    supabase.from("public_holidays").select("date").is("archived_at", null),
    supabase.from("settings").select("key, value").in("key", ["weekend_days", "shift_deadline_on_holiday"]),
  ]);
  const weekendSetting = set.data?.find((s) => s.key === "weekend_days")?.value;
  const weekend = Array.isArray(weekendSetting)
    ? weekendSetting.map((d) => DAY[String(d)]).filter((d): d is IsoWeekday => d !== undefined)
    : [...UAE_WEEKEND];
  return {
    calendar: { holidays: new Set(rowsOf(hol).map((h) => String(h.date))), weekend: weekend.length ? weekend : [...UAE_WEEKEND] },
    shiftOnNonWorkingDay: set.data?.find((s) => s.key === "shift_deadline_on_holiday")?.value === true,
  };
}

export async function loadSettings(supabase: SupabaseClient, keys: string[]): Promise<Record<string, unknown>> {
  const { data, error: readError } = await supabase.from("settings").select("key, value").in("key", keys);
  if (readError) throw readError; // never show "nothing" because a read failed
  return Object.fromEntries((data ?? []).map((s) => [String(s.key), s.value]));
}

export function numberSetting(settings: Record<string, unknown>, key: string, fallback: number): number {
  const v = settings[key];
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

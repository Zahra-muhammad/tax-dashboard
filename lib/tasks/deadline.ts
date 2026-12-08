import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadCalendar, loadTaxRules } from "@/lib/data/rules";
import { isIsoDate, type IsoDate } from "@/lib/tax-rules/dates";
import { computeLegalDeadline, type DeadlineResult, type DeadlineRuleType } from "@/lib/tax-rules/deadlines";
import { penaltyAtRisk, type PenaltyAtRisk } from "@/lib/tax-rules/penalties";
import { expectedEndFor } from "@/lib/tax-rules/timeline";

export interface ServiceDeadlineInfo {
  serviceCode: string;
  trackerCode: string;
  expectedDays: number | null;
  startMonthsBeforeDeadline: number | null;
  ruleType: DeadlineRuleType;
  taxRuleKey: string | null;
  eventLabel: string | null;
  description: string | null;
}

export async function serviceDeadlineInfo(supabase: SupabaseClient, serviceId: string): Promise<ServiceDeadlineInfo | null> {
  const { data } = await supabase
    .from("services")
    .select("code, start_months_before_deadline, tracker:tracker_types(code, expected_days), rules:deadline_rules(rule_type, tax_rule_key, event_label, description, archived_at)")
    .eq("id", serviceId)
    .maybeSingle();
  if (!data) return null;
  const tracker = data.tracker as unknown as { code: string; expected_days: number | null } | null;
  const rule = ((data.rules as unknown as { rule_type: string; tax_rule_key: string | null; event_label: string | null; description: string | null; archived_at: string | null }[] | null) ?? []).find(
    (r) => r.archived_at === null,
  );
  return {
    serviceCode: String(data.code),
    trackerCode: tracker?.code ?? "advisory",
    expectedDays: tracker?.expected_days ?? null,
    startMonthsBeforeDeadline: data.start_months_before_deadline === null ? null : Number(data.start_months_before_deadline),
    ruleType: (rule?.rule_type ?? "manual") as DeadlineRuleType,
    taxRuleKey: rule?.tax_rule_key ?? null,
    eventLabel: rule?.event_label ?? null,
    description: rule?.description ?? null,
  };
}

export interface ComputedDeadline {
  result: DeadlineResult;
  penalty: PenaltyAtRisk;
  info: ServiceDeadlineInfo;
}

/** The legal deadline for a service, from the rules and the holiday calendar. */
export async function deadlineForService(
  supabase: SupabaseClient,
  serviceId: string,
  dates: { periodEnd?: string | null; eventDate?: string | null },
): Promise<ComputedDeadline | null> {
  const info = await serviceDeadlineInfo(supabase, serviceId);
  if (!info) return null;
  const [rules, { calendar, shiftOnNonWorkingDay }] = await Promise.all([loadTaxRules(supabase), loadCalendar(supabase)]);
  const periodEnd = dates.periodEnd && isIsoDate(dates.periodEnd) ? dates.periodEnd : null;
  const eventDate = dates.eventDate && isIsoDate(dates.eventDate) ? dates.eventDate : null;
  const result = computeLegalDeadline({ ruleType: info.ruleType, taxRuleKey: info.taxRuleKey, periodEnd, eventDate }, rules, { calendar, shiftOnNonWorkingDay });
  const penalty = penaltyAtRisk(info.serviceCode, result.kind === "date" ? result.date : null, rules);
  return { result, penalty, info };
}

/** Expected end: tracker's expected days from the start; for returns, the legal deadline. */
export function expectedEnd(info: ServiceDeadlineInfo, startedAt: IsoDate, legalDeadline: IsoDate | null): IsoDate | null {
  return expectedEndFor(info.trackerCode, info.expectedDays, startedAt, legalDeadline);
}

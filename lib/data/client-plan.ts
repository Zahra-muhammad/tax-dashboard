import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { PlanContext, PlanService, ServiceTax } from "@/lib/clients/plan";
import { loadCalendar, loadTaxRules } from "@/lib/data/rules";
import type { RepeatKind } from "@/lib/proposals/plan";
import { dubaiToday } from "@/lib/tax-rules/dates";
import type { DeadlineRuleType } from "@/lib/tax-rules/deadlines";
import { rowsOf } from "./must";

/** Every service (Pillar Two included, shown as on hold), with what a plan needs to know about it. */
export async function loadPlanServices(supabase: SupabaseClient): Promise<PlanService[]> {
  const res = await supabase
    .from("services")
    .select(
      "id, code, name, short_name, tax, enabled, on_hold_reason, recurrence_frequency, sort_order, tracker:tracker_types(code, expected_days), rules:deadline_rules(rule_type, tax_rule_key, event_label, description, archived_at), items:service_checklist_items(kind, label, required, sort_order, archived_at)",
    )
    .is("archived_at", null)
    .order("sort_order");
  return rowsOf(res).map((s) => {
    const tracker = s.tracker as unknown as { code: string; expected_days: number | null } | null;
    const rule = ((s.rules as unknown as { rule_type: string; tax_rule_key: string | null; event_label: string | null; description: string | null; archived_at: string | null }[] | null) ?? []).find(
      (r) => r.archived_at === null,
    );
    const items = ((s.items as unknown as { kind: string; label: string; required: boolean; sort_order: number; archived_at: string | null }[] | null) ?? [])
      .filter((i) => i.archived_at === null)
      .sort((a, b) => a.sort_order - b.sort_order);
    const freq = s.recurrence_frequency === "yearly" || s.recurrence_frequency === "per_vat_period" ? (s.recurrence_frequency as RepeatKind) : null;
    return {
      id: String(s.id),
      code: String(s.code),
      name: String(s.name),
      shortName: String(s.short_name),
      tax: s.tax as ServiceTax,
      enabled: s.enabled === true,
      onHoldReason: s.on_hold_reason ? String(s.on_hold_reason) : null,
      repeats: freq,
      ruleType: (rule?.rule_type ?? "manual") as DeadlineRuleType,
      taxRuleKey: rule?.tax_rule_key ?? null,
      eventLabel: rule?.event_label ?? null,
      ruleDescription: rule?.description ?? null,
      trackerCode: tracker?.code ?? "advisory",
      expectedDays: tracker?.expected_days ?? null,
      checklist: items.map((i) => ({ kind: i.kind === "information" ? "information" : "document", label: String(i.label), required: i.required === true })),
    } satisfies PlanService;
  });
}

/**
 * What the "Services & plan" tab needs to work the plan out in the browser, with the same
 * pure functions the server uses on save.
 */
export async function loadPlanContext(supabase: SupabaseClient): Promise<PlanContext> {
  const [services, rules, { calendar, shiftOnNonWorkingDay }] = await Promise.all([loadPlanServices(supabase), loadTaxRules(supabase), loadCalendar(supabase)]);
  return { services, rules, holidays: [...calendar.holidays], weekend: [...calendar.weekend], shiftOnNonWorkingDay, today: dubaiToday() };
}

import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Role } from "@/lib/auth/permissions";
import { friendlyError, logError } from "@/lib/log-error";
import { dubaiToday, isoDate } from "@/lib/tax-rules/dates";
import { financialYearEnding, vatPeriodContaining } from "@/lib/tax-rules/periods";
import { deadlineForService, expectedEnd } from "./deadline";

export interface NewTask {
  clientId: string;
  serviceId: string;
  periodEnd?: string;
  eventDate?: string;
  manualDeadline?: string;
  assigneeId?: string;
  reviewerId?: string;
  notes?: string;
  ftaReference?: string;
}

/**
 * Creates one task: the period, the legal deadline (from the rules, or typed by hand) and the
 * expected end. Used by the "New task" page and by the assistant, so both do exactly the same.
 * Staff always create their own tasks; the database checks that again.
 */
export async function createTaskFrom(supabase: SupabaseClient, user: { id: string; role: Role }, t: NewTask): Promise<{ id: string } | { error: string }> {
  const [service, client] = await Promise.all([
    supabase.from("services").select("code, enabled, tax").eq("id", t.serviceId).maybeSingle(),
    supabase.from("clients").select("vat_tax_period, vat_period_start_month").eq("id", t.clientId).is("archived_at", null).maybeSingle(),
  ]);
  if (service.error || client.error) {
    logError(service.error ?? client.error, { where: "create task: read" });
    return { error: "The client or the service couldn't be read. Please try again." };
  }
  if (!service.data?.enabled) return { error: "This service is switched off or on hold." };
  if (!client.data) return { error: "That client doesn't exist or is archived." };

  // the tax period, for returns
  let periodStart: string | null = null;
  let periodLabel: string | null = null;
  if (t.periodEnd) {
    if (service.data.code === "CT-1.4") {
      const p = financialYearEnding(isoDate(t.periodEnd));
      periodStart = p.start;
      periodLabel = p.label;
    } else if (service.data.code === "VAT-2.4" && client.data.vat_tax_period) {
      const p = vatPeriodContaining(isoDate(t.periodEnd), client.data.vat_tax_period as "monthly" | "quarterly", Number(client.data.vat_period_start_month ?? 1));
      periodStart = p.start;
      periodLabel = p.label;
    }
  }

  const computed = await deadlineForService(supabase, t.serviceId, { periodEnd: t.periodEnd, eventDate: t.eventDate });
  if (!computed) return { error: "Service not found." };
  let legalDeadline: string | null = null;
  let source: "rule" | "manual" | "none" = "none";
  let ruleKey: string | null = null;
  if (t.manualDeadline) {
    legalDeadline = t.manualDeadline;
    source = "manual";
  } else if (computed.result.kind === "date") {
    legalDeadline = computed.result.date;
    source = "rule";
    ruleKey = computed.result.ruleKey;
  }
  const today = dubaiToday();

  const { data, error } = await supabase.rpc("create_task", {
    p: {
      client_id: t.clientId,
      service_id: t.serviceId,
      period_label: periodLabel,
      period_start: periodStart,
      period_end: t.periodEnd ?? null,
      event_date: t.eventDate ?? null,
      assignee_id: user.role === "staff" ? user.id : (t.assigneeId ?? user.id),
      reviewer_id: t.reviewerId ?? null,
      legal_deadline: legalDeadline,
      legal_deadline_source: source,
      legal_deadline_rule_key: ruleKey,
      expected_end: expectedEnd(computed.info, today, legalDeadline ? isoDate(legalDeadline) : null),
      started_at: today,
      notes: t.notes ?? null,
      fta_reference: t.ftaReference ?? null,
    },
  });
  if (error || !data) {
    logError(error, { where: "create task" });
    return { error: friendlyError(error) };
  }
  return { id: String(data) };
}

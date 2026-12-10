"use server";

import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { loadCalendar, loadTaxRules } from "@/lib/data/rules";
import { listHtml } from "@/lib/email/render";
import { emailNote } from "@/lib/email/note";
import { queueClientEmail } from "@/lib/email/queue";
import { createClient } from "@/lib/supabase/server";
import { dubaiToday, formatDate } from "@/lib/tax-rules/dates";
import { computeLegalDeadline } from "@/lib/tax-rules/deadlines";
import { lastEndedFinancialYear, lastEndedVatPeriod } from "@/lib/tax-rules/periods";

export interface BulkState {
  done?: boolean;
  queued?: number;
  skipped?: string[];
  /** what happened to the emails */
  note?: string;
  error?: string;
}

const schema = z.object({
  template: z.enum(["vat_data_request", "ct_data_request"]),
  client_ids: z.array(z.uuid()).min(1, "Tick at least one client.").max(500),
});

/** Bulk action on the Clients list, e.g. "Email this quarter's VAT data request to every VAT client". */
export async function bulkEmailAction(_prev: BulkState, formData: FormData): Promise<BulkState> {
  await getCurrentUser();
  const parsed = schema.safeParse({ template: formData.get("template"), client_ids: formData.getAll("client_ids") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Choose clients and an email." };

  const supabase = await createClient();
  const [{ data: clients }, rules, { calendar, shiftOnNonWorkingDay }, checklist] = await Promise.all([
    supabase
      .from("clients")
      .select("id, legal_name, vat_trn, vat_tax_period, vat_period_start_month, financial_year_end_month, financial_year_end_day")
      .in("id", parsed.data.client_ids),
    loadTaxRules(supabase),
    loadCalendar(supabase),
    supabase.from("service_checklist_items").select("label, services!inner(code)").eq("services.code", "CT-1.4").eq("kind", "document").order("sort_order"),
  ]);
  const today = dubaiToday();
  const skipped: string[] = [];
  let queued = 0;

  for (const c of clients ?? []) {
    const name = String(c.legal_name);
    let vars: Record<string, string>;
    let dedupe: string;
    if (parsed.data.template === "vat_data_request") {
      if (!c.vat_trn || !c.vat_tax_period || !c.vat_period_start_month) {
        skipped.push(`${name}: not VAT registered`);
        continue;
      }
      const p = lastEndedVatPeriod(today, c.vat_tax_period as "monthly" | "quarterly", Number(c.vat_period_start_month));
      const dl = computeLegalDeadline({ ruleType: "days_after_period_end", taxRuleKey: "vat.return.days_after_period_end", periodEnd: p.end }, rules, { calendar, shiftOnNonWorkingDay });
      vars = { period_label: p.label, deadline: dl.kind === "date" ? formatDate(dl.date) : "to be confirmed" };
      dedupe = `bulk:vat_data_request:${c.id}:${p.end}`;
    } else {
      if (!c.financial_year_end_month || !c.financial_year_end_day) {
        skipped.push(`${name}: no financial year end`);
        continue;
      }
      const p = lastEndedFinancialYear(today, Number(c.financial_year_end_month), Number(c.financial_year_end_day));
      const dl = computeLegalDeadline({ ruleType: "months_after_year_end", taxRuleKey: "ct.return.months_after_period_end", periodEnd: p.end }, rules, { calendar, shiftOnNonWorkingDay });
      vars = {
        period_label: p.label,
        deadline: dl.kind === "date" ? formatDate(dl.date) : "to be confirmed",
        checklist_html: listHtml((checklist.data ?? []).map((i) => String(i.label))),
      };
      dedupe = `bulk:ct_data_request:${c.id}:${p.end}`;
    }
    const result = await queueClientEmail(supabase, { templateKey: parsed.data.template, clientId: String(c.id), vars, dedupeKey: dedupe });
    if (result.queued) queued += 1;
    else skipped.push(`${name}: ${result.reason}`);
  }
  return { done: true, queued, skipped, note: queued ? emailNote("They are on their way to the clients.", "") : undefined };
}

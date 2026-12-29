import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { applyOverrides, defaultWording, type Wording } from "@/lib/proposals/wording";
import type { PaymentTerm, PlanLine } from "@/lib/proposals/plan";
import { loadSettings } from "./rules";
import { rowsOf } from "./must";

const lineSchema = z.object({
  id: z.uuid(),
  service_id: z.uuid(),
  description: z.string(),
  quantity: z.number(),
  unit_fee_fils: z.number(),
  line_total_fils: z.number(),
  sort_order: z.number(),
  service: z.object({
    code: z.string(),
    name: z.string(),
    short_name: z.string(),
    tax: z.string(),
    scope_text: z.string().nullable(),
    assumptions_text: z.string().nullable(),
    exclusions_text: z.string().nullable(),
    recurrence_frequency: z.string().nullable(),
  }),
});

const proposalSchema = z.object({
  id: z.uuid(),
  ref_no: z.string(),
  client_id: z.uuid(),
  status: z.string(),
  payment_term: z.enum(["advance_100", "on_submission", "on_completion", "split_50_50", "retainer"]),
  retainer_frequency: z.enum(["monthly", "quarterly"]).nullable(),
  valid_until: z.string().nullable(),
  vat_rate_bp: z.number(),
  subtotal_fils: z.number(),
  vat_fils: z.number(),
  total_fils: z.number(),
  body_overrides: z.unknown(),
  needs_approval: z.boolean(),
  sent_at: z.string().nullable(),
  accepted_at: z.string().nullable(),
  rejected_at: z.string().nullable(),
  approved_by: z.string().nullable(),
  approved_at: z.string().nullable(),
  renewed_from_id: z.string().nullable(),
  created_by: z.string().nullable(),
  created_at: z.string(),
  // the approved CT filing design's own values (lib/proposals/document/data.ts)
  letter_ref: z.string().nullable(),
  letter_date: z.string().nullable(),
  licence_authority: z.string().nullable(),
  licence_no: z.string().nullable(),
  business_activities: z.string().nullable(),
  tax_year: z.number().nullable(),
  payment_terms_text: z.string().nullable(),
  timeline: z.unknown(),
  signatory_name: z.string().nullable(),
  signatory_title: z.string().nullable(),
  client: z.object({
    legal_name: z.string(),
    trade_license_no: z.string().nullable(),
    ct_trn: z.string().nullable(),
    vat_trn: z.string().nullable(),
    address: z.string().nullable(),
    financial_year_end_month: z.number().nullable(),
    financial_year_end_day: z.number().nullable(),
    vat_tax_period: z.enum(["monthly", "quarterly"]).nullable(),
    vat_period_start_month: z.number().nullable(),
  }),
});

export type FullProposal = z.infer<typeof proposalSchema> & {
  lines: z.infer<typeof lineSchema>[];
  checklists: Record<string, string[]>;
  wording: Wording;
  company: { name: string; address: string | null; trn: string | null; email: string | null; phone: string | null };
  /** Settings → General: who signs a CT filing proposal unless the proposal says otherwise. */
  signatoryDefaults: { name: string | null; title: string | null };
};

export async function loadFullProposal(supabase: SupabaseClient, id: string): Promise<FullProposal | null> {
  const { data, error: readError } = await supabase
    .from("proposals")
    .select("*, client:clients(legal_name, trade_license_no, ct_trn, vat_trn, address, financial_year_end_month, financial_year_end_day, vat_tax_period, vat_period_start_month)")
    .eq("id", id)
    .is("archived_at", null)
    .maybeSingle();
  if (readError) throw readError; // never show "nothing" because a read failed
  if (!data) return null;
  const p = proposalSchema.parse(data);
  const [linesRes, settings] = await Promise.all([
    supabase
      .from("proposal_lines")
      .select("id, service_id, description, quantity, unit_fee_fils, line_total_fils, sort_order, service:services(code, name, short_name, tax, scope_text, assumptions_text, exclusions_text, recurrence_frequency)")
      .eq("proposal_id", id)
      .is("archived_at", null)
      .order("sort_order"),
    loadSettings(supabase, ["company_name", "company_address", "company_trn", "company_email", "company_phone", "proposal_signatory_name", "proposal_signatory_title"]),
  ]);
  const lines = z.array(lineSchema).parse(rowsOf(linesRes));
  const items = lines.length
    ? rowsOf(await supabase.from("service_checklist_items").select("service_id, label, kind").in("service_id", lines.map((l) => l.service_id)).is("archived_at", null).order("sort_order"))
    : [];
  const checklists: Record<string, string[]> = {};
  for (const i of items) checklists[String(i.service_id)] = [...(checklists[String(i.service_id)] ?? []), String(i.label)];
  const str = (k: string) => (typeof settings[k] === "string" ? (settings[k] as string) : null);
  const base = defaultWording(
    p.client.legal_name,
    p.payment_term as PaymentTerm,
    lines.map((l) => ({ code: l.service.code, name: l.service.name, scope_text: l.service.scope_text, assumptions_text: l.service.assumptions_text, exclusions_text: l.service.exclusions_text, checklist: checklists[l.service_id] ?? [] })),
  );
  return {
    ...p,
    lines,
    checklists,
    wording: applyOverrides(base, p.body_overrides),
    company: { name: str("company_name") ?? "FinApt Group", address: str("company_address"), trn: str("company_trn"), email: str("company_email"), phone: str("company_phone") },
    signatoryDefaults: { name: str("proposal_signatory_name"), title: str("proposal_signatory_title") },
  };
}

export function planLines(p: FullProposal): PlanLine[] {
  return p.lines.map((l) => ({
    id: l.id,
    service_id: l.service_id,
    service_code: l.service.code,
    short_name: l.service.short_name,
    description: l.description,
    quantity: l.quantity,
    unit_fee_fils: l.unit_fee_fils,
    line_total_fils: l.line_total_fils,
    recurrence_frequency: l.service.recurrence_frequency === "yearly" || l.service.recurrence_frequency === "per_vat_period" ? l.service.recurrence_frequency : null,
  }));
}

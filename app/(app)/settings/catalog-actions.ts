"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireArea } from "@/lib/auth/session";
import { friendlyError } from "@/lib/log-error";
import { parseAedToFils } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";
import { parseHolidayLines } from "@/lib/holidays";

export interface CatalogState {
  ok?: boolean;
  error?: string;
  message?: string;
}

const text = (max: number) => z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? null : v), z.string().max(max).nullable());

// ----------------------------------------------------------------- services
const serviceSchema = z.object({
  id: z.uuid(),
  default_fee: z.string(),
  scope_text: text(8000),
  assumptions_text: text(8000),
  exclusions_text: text(8000),
  enabled: z.enum(["true", "false"]),
});

export async function updateServiceAction(_prev: CatalogState, formData: FormData): Promise<CatalogState> {
  await requireArea("settings-admin");
  const parsed = serviceSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Check the fields." };
  const fee = parsed.data.default_fee.trim() === "" ? null : parseAedToFils(parsed.data.default_fee);
  if (fee !== null && fee < 0) return { error: "Enter the fee in AED, e.g. 5,000." };
  if (parsed.data.default_fee.trim() !== "" && fee === null) return { error: "Enter the fee in AED, e.g. 5,000." };
  const supabase = await createClient();
  const { error } = await supabase
    .from("services")
    .update({
      default_fee_fils: fee,
      scope_text: parsed.data.scope_text,
      assumptions_text: parsed.data.assumptions_text,
      exclusions_text: parsed.data.exclusions_text,
      enabled: parsed.data.enabled === "true",
    })
    .eq("id", parsed.data.id);
  if (error) return { error: friendlyError(error) };
  revalidatePath("/settings/services");
  return { ok: true, message: "Saved." };
}

const itemSchema = z.object({ service_id: z.uuid(), label: z.string().trim().min(2).max(300), kind: z.enum(["document", "information"]), required: z.enum(["true", "false"]) });

export async function addServiceChecklistItemAction(_prev: CatalogState, formData: FormData): Promise<CatalogState> {
  await requireArea("settings-admin");
  const parsed = itemSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Write the item (at least 2 characters)." };
  const supabase = await createClient();
  const { error } = await supabase.from("service_checklist_items").insert({ ...parsed.data, required: parsed.data.required === "true", sort_order: 999 });
  if (error) return { error: friendlyError(error) };
  revalidatePath("/settings/services");
  return { ok: true };
}

export async function archiveChecklistItemAction(formData: FormData): Promise<void> {
  await requireArea("settings-admin");
  const supabase = await createClient();
  await supabase.from("service_checklist_items").update({ archived_at: new Date().toISOString() }).eq("id", z.uuid().parse(formData.get("id")));
  revalidatePath("/settings/services");
}

const ruleSchema = z.object({
  id: z.uuid(),
  rule_type: z.enum(["months_after_year_end", "days_after_period_end", "days_after_event", "business_days_after_event", "months_after_event", "fixed_date", "manual"]),
  tax_rule_key: z.preprocess((v) => (v === "" ? null : v), z.string().regex(/^[a-z0-9_.]+$/).nullable()),
  event_label: text(200),
  description: z.string().trim().min(3).max(500),
});

/** Admin edits how a service's deadline is worked out (the Head then re-confirms it). */
export async function updateDeadlineRuleAction(_prev: CatalogState, formData: FormData): Promise<CatalogState> {
  await requireArea("settings-admin");
  const parsed = ruleSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Check the deadline rule." };
  if ((parsed.data.rule_type === "manual") !== (parsed.data.tax_rule_key === null)) {
    return { error: "Pick a tax rule for this type, or choose 'manual' with no rule." };
  }
  const supabase = await createClient();
  const { error } = await supabase
    .from("deadline_rules")
    .update({ rule_type: parsed.data.rule_type, tax_rule_key: parsed.data.tax_rule_key, event_label: parsed.data.event_label, description: parsed.data.description })
    .eq("id", parsed.data.id);
  if (error) return { error: friendlyError(error) };
  revalidatePath("/settings/services");
  return { ok: true, message: "Saved. The Head of department needs to confirm it again." };
}

// ----------------------------------------------------------------- trackers
const trackerSchema = z.object({
  id: z.uuid(),
  expected_days: z.preprocess((v) => (v === "" ? null : Number(v)), z.number().int().min(1).max(3650).nullable()),
  warn_day: z.preprocess((v) => (v === "" ? null : Number(v)), z.number().int().min(1).max(3650).nullable()),
  escalate_day: z.preprocess((v) => (v === "" ? null : Number(v)), z.number().int().min(1).max(3650).nullable()),
  follow_up_every_days: z.preprocess((v) => (v === "" ? null : Number(v)), z.number().int().min(1).max(365).nullable()),
});

export async function updateTrackerAction(_prev: CatalogState, formData: FormData): Promise<CatalogState> {
  await requireArea("settings-admin");
  const parsed = trackerSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Use whole numbers of days." };
  const supabase = await createClient();
  const { id, ...changes } = parsed.data;
  const { error } = await supabase.from("tracker_types").update(changes).eq("id", id);
  if (error) return { error: friendlyError(error) };
  revalidatePath("/settings/trackers");
  return { ok: true, message: "Saved." };
}

// ----------------------------------------------------------------- holidays
export async function addHolidaysAction(_prev: CatalogState, formData: FormData): Promise<CatalogState> {
  await requireArea("settings-admin");
  const parsed = parseHolidayLines(String(formData.get("lines") ?? ""));
  if ("error" in parsed) return { error: parsed.error };
  if (parsed.length === 0) return { error: "Add at least one holiday." };
  const supabase = await createClient();
  const { error } = await supabase.from("public_holidays").insert(parsed);
  if (error) return { error: error.message.includes("duplicate") ? "One of those dates is already a holiday." : friendlyError(error) };
  revalidatePath("/settings/holidays");
  return { ok: true, message: `${parsed.length} holiday${parsed.length === 1 ? "" : "s"} added. Deadlines counted in business days now skip them.` };
}

export async function archiveHolidayAction(formData: FormData): Promise<void> {
  await requireArea("settings-admin");
  const supabase = await createClient();
  await supabase.from("public_holidays").update({ archived_at: new Date().toISOString() }).eq("id", z.uuid().parse(formData.get("id")));
  revalidatePath("/settings/holidays");
}

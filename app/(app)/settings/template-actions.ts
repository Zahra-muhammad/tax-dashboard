"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireArea } from "@/lib/auth/session";
import { placeholdersIn } from "@/lib/email/render";
import { friendlyError } from "@/lib/log-error";
import { createClient } from "@/lib/supabase/server";

export interface TemplateState {
  ok?: boolean;
  error?: string;
}

const KNOWN = new Set([
  "client_name", "contact_name", "company_name", "service_name", "period_label", "deadline", "checklist_html",
  "invoice_no", "amount", "due_date", "ref_no", "valid_until", "fta_reference", "item", "expiry_date",
]);

export async function updateTemplateAction(_prev: TemplateState, formData: FormData): Promise<TemplateState> {
  await requireArea("settings-admin");
  const parsed = z
    .object({ id: z.uuid(), subject: z.string().trim().min(3).max(200), body_html: z.string().trim().min(10).max(20000) })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Write a subject and a body." };
  const unknown = [...placeholdersIn(parsed.data.subject), ...placeholdersIn(parsed.data.body_html)].filter((p) => !KNOWN.has(p));
  if (unknown.length) return { error: `Unknown placeholder: ${unknown.map((u) => `{{${u}}}`).join(", ")}` };
  if (/<script|javascript:|on\w+\s*=/i.test(parsed.data.body_html)) return { error: "Scripts and event handlers aren't allowed in emails." };
  const supabase = await createClient();
  const { error } = await supabase.from("email_templates").update({ subject: parsed.data.subject, body_html: parsed.data.body_html }).eq("id", parsed.data.id);
  if (error) return { error: friendlyError(error) };
  revalidatePath("/settings/templates");
  return { ok: true };
}

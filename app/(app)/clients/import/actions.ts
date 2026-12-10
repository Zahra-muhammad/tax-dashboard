"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { CLIENT_STATUSES, CLIENT_TYPES, LEGAL_FORMS, TAX_TREATMENTS, TRN_RE, VAT_PERIODS } from "@/lib/clients/schema";
import { loadPlanContext } from "@/lib/data/client-plan";
import { checkAgainstExisting, type Candidate, type ExistingClient } from "@/lib/import/clients";
import { readWorkbook, type SheetData } from "@/lib/import/excel";
import { buildImportPlan, WORK_STATES, type ImportWork } from "@/lib/import/work";
import { friendlyError, logError } from "@/lib/log-error";
import { emailNotificationsSoon } from "@/lib/notifications/deliver";
import { createClient } from "@/lib/supabase/server";
import { isIsoDate, isoDate } from "@/lib/tax-rules/dates";

const MAX_BYTES = 4 * 1024 * 1024;
/** One call saves at most this many clients; the page sends the file in parts and shows how far it is. */
const MAX_PART = 25;

export async function analyzeWorkbookAction(formData: FormData): Promise<{ sheets: SheetData[] } | { error: string }> {
  await getCurrentUser();
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose an Excel or CSV file." };
  if (file.size > MAX_BYTES) return { error: "The file is larger than 4 MB. Split it into smaller files." };
  if (!/\.(xlsx|xls|csv)$/i.test(file.name)) return { error: "Upload an .xlsx, .xls or .csv file." };
  try {
    const sheets = readWorkbook(new Uint8Array(await file.arrayBuffer())).filter((s) => s.headers.length > 0);
    if (sheets.length === 0) return { error: "No data was found in this file." };
    return { sheets };
  } catch (error) {
    logError(error, { where: "read import workbook" });
    return { error: "This file couldn't be read. Is it a valid Excel file?" };
  }
}

/** The clients already in the app: the page checks the file against them before anything is saved. */
export async function existingClientsAction(): Promise<ExistingClient[]> {
  await getCurrentUser();
  const supabase = await createClient();
  const out: ExistingClient[] = [];
  // the database returns at most 1,000 rows at a time: read every page, or duplicates could slip through
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from("clients").select("id, legal_name, ct_trn, vat_trn, trade_license_no").is("archived_at", null).order("id").range(from, from + 999);
    if (error) throw error; // a failed read must never look like "no duplicates"
    out.push(
      ...(data ?? []).map((c) => ({
        id: String(c.id),
        legal_name: String(c.legal_name),
        ct_trn: c.ct_trn ? String(c.ct_trn) : null,
        vat_trn: c.vat_trn ? String(c.vat_trn) : null,
        trade_license_no: c.trade_license_no ? String(c.trade_license_no) : null,
      })),
    );
    if ((data ?? []).length < 1000) return out;
  }
}

const opt = <T extends readonly [string, ...string[]]>(values: T) => z.enum(values).nullable();
const date = z.string().refine(isIsoDate).nullable();
const recordSchema = z
  .object({
    legal_name: z.string().trim().min(2).max(200),
    trade_name: z.string().max(200).nullable(),
    legal_form: opt(LEGAL_FORMS),
    client_type: opt(CLIENT_TYPES),
    tax_treatment: opt(TAX_TREATMENTS),
    status: opt(CLIENT_STATUSES),
    ct_trn: z.string().regex(TRN_RE).nullable(),
    vat_trn: z.string().regex(TRN_RE).nullable(),
    trade_license_no: z.string().max(60).nullable(),
    trade_license_expiry: date,
    financial_year_end_month: z.number().int().min(1).max(12).nullable(),
    financial_year_end_day: z.number().int().min(1).max(31).nullable(),
    last_12m_revenue_fils: z.number().int().min(0).nullable(),
    last_12m_taxable_sales_fils: z.number().int().min(0).nullable(),
    vat_tax_period: opt(VAT_PERIODS),
    vat_period_start_month: z.number().int().min(1).max(12).nullable(),
    owner_id: z.uuid().nullable(),
    address: z.string().max(500).nullable(),
    notes: z.string().max(4000).nullable(),
  })
  .strip();
const contactSchema = z.object({ name: z.string().min(1).max(120), email: z.email().nullable().catch(null), phone: z.string().max(40).nullable(), is_primary: z.boolean() });
const workSchema = z.object({ code: z.string().max(20), state: z.enum(WORK_STATES), event_date: date, deadline: date, also_open: z.array(z.string().refine(isIsoDate)).optional() });
const partSchema = z.array(z.object({ key: z.string(), client: z.unknown(), contacts: z.unknown(), work: z.array(workSchema), legal_name: z.string() })).max(MAX_PART);

export interface ImportPartResult {
  imported: { key: string; clientId: string; tasks: number; repeats: number }[];
  failed: { key: string; name: string; error: string }[];
}

/**
 * Saves part of the file. Each client is saved with its contacts, repeating returns and open work in
 * ONE go: if anything is refused, that client isn't saved at all, the others are, and the page lists it.
 * Runs as the logged-in person. Duplicates are checked again here.
 */
export async function importPartAction(candidates: Candidate[]): Promise<ImportPartResult | { error: string }> {
  await getCurrentUser();
  const parsed = partSchema.safeParse(candidates.map((c) => ({ key: c.key, client: c.client, contacts: c.contacts, work: c.work, legal_name: String(c.client?.legal_name ?? "") })));
  if (!parsed.success) return { error: "This part of the file couldn't be read. Press Preview again." };
  const supabase = await createClient();
  const [existing, ctx] = await Promise.all([existingClientsAction(), loadPlanContext(supabase)]);
  const checked = new Map(checkAgainstExisting(candidates, existing).map((c) => [c.key, c.status]));
  const result: ImportPartResult = { imported: [], failed: [] };

  for (const item of parsed.data) {
    const fail = (error: string) => result.failed.push({ key: item.key, name: item.legal_name || "A row without a name", error });
    const status = checked.get(item.key);
    if (status === "duplicate" || status === "invalid") {
      fail("Already in the app, or without a name.");
      continue;
    }
    const rec = recordSchema.safeParse(item.client);
    if (!rec.success) {
      fail(`A value can't be used (${rec.error.issues[0]?.path.join(".") ?? "unknown"}).`);
      continue;
    }
    const contacts = z.array(contactSchema).safeParse(item.contacts);
    const work: ImportWork[] = item.work.map((w) => ({
      code: w.code,
      state: w.state,
      event_date: w.event_date ? isoDate(w.event_date) : null,
      deadline: w.deadline ? isoDate(w.deadline) : null,
    }));
    const { plan } = buildImportPlan(work, rec.data, ctx);
    const { data, error } = await supabase.rpc("create_client_with_plan", {
      p_client: { ...rec.data, status: rec.data.status ?? "active" },
      p_emirates_id_no: null,
      p_passport_no: null,
      p_contacts: contacts.success ? contacts.data : [],
      // "import": no entry per task in people's notifications; finishImportAction sends one summary each
      p_plan: { tasks: plan.tasks, recurrences: plan.recurrences, import: true },
    });
    if (error || !data) {
      logError(error, { where: "import client" });
      fail(error?.message.includes("duplicate key") ? "Another client already has this TRN or trade licence number." : friendlyError(error));
      continue;
    }
    const saved = data as { client_id: string; tasks: string[]; repeats: number };
    result.imported.push({ key: item.key, clientId: saved.client_id, tasks: saved.tasks.length, repeats: saved.repeats });
  }
  revalidatePath("/clients");
  revalidatePath("/my-work");
  return result;
}

/**
 * After the last part (or when the import stopped half-way): one notification each for the person who
 * ran it, the Head of department, and everyone who got clients or work from it. The database counts.
 */
export async function finishImportAction(clientIds: string[], notSaved: number): Promise<void> {
  await getCurrentUser();
  const parsed = z.object({ clientIds: z.array(z.uuid()).max(5000), notSaved: z.number().int().min(0).max(100_000) }).safeParse({ clientIds, notSaved });
  if (!parsed.success) return;
  const supabase = await createClient();
  const { error } = await supabase.rpc("finish_import", { p_client_ids: parsed.data.clientIds, p_not_saved: parsed.data.notSaved });
  if (error) {
    // the clients are saved either way; only the summary is missing
    logError(error, { where: "finish import" });
    return;
  }
  emailNotificationsSoon();
}

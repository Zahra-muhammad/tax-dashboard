"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { CLIENT_STATUSES, CLIENT_TYPES, LEGAL_FORMS, TAX_TREATMENTS, TRN_RE } from "@/lib/clients/schema";
import { checkAgainstExisting, type Candidate, type ExistingClient } from "@/lib/import/clients";
import { readWorkbook, type SheetData } from "@/lib/import/excel";
import { friendlyError, logError } from "@/lib/log-error";
import { createClient } from "@/lib/supabase/server";
import { isIsoDate } from "@/lib/tax-rules/dates";

const MAX_BYTES = 4 * 1024 * 1024;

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

async function existingClients(): Promise<ExistingClient[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("clients").select("id, legal_name, ct_trn, vat_trn, trade_license_no").is("archived_at", null).limit(10000);
  return (data ?? []).map((c) => ({
    id: String(c.id),
    legal_name: String(c.legal_name),
    ct_trn: c.ct_trn ? String(c.ct_trn) : null,
    vat_trn: c.vat_trn ? String(c.vat_trn) : null,
    trade_license_no: c.trade_license_no ? String(c.trade_license_no) : null,
  }));
}

/** Flags candidates whose TRN / licence number already belongs to a client in the app. */
export async function checkDuplicatesAction(candidates: Candidate[]): Promise<Candidate[]> {
  await getCurrentUser();
  return checkAgainstExisting(candidates, await existingClients());
}

const opt = <T extends readonly [string, ...string[]]>(values: T) => z.enum(values).nullable();
const recordSchema = z.object({
  legal_name: z.string().trim().min(2).max(200),
  trade_name: z.string().max(200).nullable(),
  legal_form: opt(LEGAL_FORMS),
  client_type: opt(CLIENT_TYPES),
  tax_treatment: opt(TAX_TREATMENTS),
  status: opt(CLIENT_STATUSES),
  ct_trn: z.string().regex(TRN_RE).nullable(),
  vat_trn: z.string().regex(TRN_RE).nullable(),
  trade_license_no: z.string().max(60).nullable(),
  trade_license_expiry: z.string().refine(isIsoDate).nullable(),
  financial_year_end_month: z.number().int().min(1).max(12).nullable(),
  financial_year_end_day: z.number().int().min(1).max(31).nullable(),
  last_12m_revenue_fils: z.number().int().min(0).nullable(),
  last_12m_taxable_sales_fils: z.number().int().min(0).nullable(),
  address: z.string().max(500).nullable(),
  notes: z.string().max(4000).nullable(),
});
const contactSchema = z.object({ name: z.string().min(1).max(120), email: z.email().nullable().catch(null), phone: z.string().max(40).nullable(), is_primary: z.boolean() });

/** Imports the chosen candidates in ONE transaction (all or nothing). Duplicates are checked again here. */
export async function runImportAction(candidates: Candidate[]): Promise<{ imported: number } | { error: string }> {
  await getCurrentUser();
  const rechecked = checkAgainstExisting(candidates, await existingClients());
  const blocked = rechecked.filter((c) => c.status === "duplicate" || c.status === "invalid");
  if (blocked.length > 0) return { error: `${blocked.length} of the chosen rows are duplicates or invalid. Untick them and try again.` };

  const payload = [];
  for (const c of rechecked) {
    const rec = recordSchema.safeParse(c.client);
    if (!rec.success) return { error: `"${c.client.legal_name || "A row"}" has an invalid value (${rec.error.issues[0]?.path.join(".")}).` };
    const contacts = z.array(contactSchema).safeParse(c.contacts);
    payload.push({ client: { ...rec.data, status: rec.data.status ?? "active" }, contacts: contacts.success ? contacts.data : [] });
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("import_clients", { p_clients: payload });
  if (error) {
    logError(error, { where: "import clients" });
    return { error: error.message.includes("duplicate key") ? "Two rows share a TRN or licence number with an existing client. Nothing was imported." : friendlyError(error) };
  }
  revalidatePath("/clients");
  return { imported: Number(data) };
}

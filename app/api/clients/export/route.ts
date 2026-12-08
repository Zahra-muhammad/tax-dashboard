import { NextResponse } from "next/server";
import { z } from "zod";
import { clientExportRows, type ExportClient } from "@/lib/clients/export";
import { xlsxResponse } from "@/lib/http";
import { writeWorkbook } from "@/lib/import/excel";
import { createClient } from "@/lib/supabase/server";

const rowSchema = z.object({
  legal_name: z.string(),
  trade_name: z.string().nullable(),
  client_type: z.string().nullable(),
  legal_form: z.string().nullable(),
  trade_license_no: z.string().nullable(),
  trade_license_expiry: z.string().nullable(),
  emirates_id_masked: z.string().nullable(),
  emirates_id_expiry: z.string().nullable(),
  passport_masked: z.string().nullable(),
  passport_expiry: z.string().nullable(),
  ct_trn: z.string().nullable(),
  vat_trn: z.string().nullable(),
  financial_year_end_month: z.number().nullable(),
  financial_year_end_day: z.number().nullable(),
  tax_treatment: z.string().nullable(),
  vat_tax_period: z.string().nullable(),
  status: z.string(),
  last_12m_revenue_fils: z.number().nullable(),
  last_12m_taxable_sales_fils: z.number().nullable(),
  owner: z.object({ full_name: z.string() }).nullable(),
});

/** Excel export of the client list (identity numbers stay masked). */
export async function GET() {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return new NextResponse("Please log in", { status: 401 });
  const { data, error } = await supabase
    .from("clients")
    .select(
      "legal_name, trade_name, client_type, legal_form, trade_license_no, trade_license_expiry, emirates_id_masked, emirates_id_expiry, passport_masked, passport_expiry, ct_trn, vat_trn, financial_year_end_month, financial_year_end_day, tax_treatment, vat_tax_period, status, last_12m_revenue_fils, last_12m_taxable_sales_fils, owner:profiles!clients_owner_id_fkey(full_name)",
    )
    .is("archived_at", null)
    .order("legal_name");
  if (error) return new NextResponse("Export failed", { status: 500 });
  const clients: ExportClient[] = z
    .array(rowSchema)
    .parse(data ?? [])
    .map(({ owner, ...c }) => ({ ...c, owner_name: owner?.full_name ?? null }));
  return xlsxResponse(writeWorkbook([{ name: "Clients", rows: clientExportRows(clients) }]), "finapt-clients");
}

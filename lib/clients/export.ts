/** Rows for the client-list Excel export. Identity numbers stay masked. */
import { formatDate, isIsoDate } from "../tax-rules/dates";
import { CLIENT_TYPE_LABELS, LEGAL_FORM_LABELS, MONTHS, STATUS_LABELS, TAX_TREATMENT_LABELS } from "./schema";

export interface ExportClient {
  legal_name: string;
  trade_name: string | null;
  client_type: string | null;
  legal_form: string | null;
  trade_license_no: string | null;
  trade_license_expiry: string | null;
  emirates_id_masked: string | null;
  emirates_id_expiry: string | null;
  passport_masked: string | null;
  passport_expiry: string | null;
  ct_trn: string | null;
  vat_trn: string | null;
  financial_year_end_month: number | null;
  financial_year_end_day: number | null;
  tax_treatment: string | null;
  vat_tax_period: string | null;
  status: string;
  owner_name: string | null;
  last_12m_revenue_fils: number | null;
  last_12m_taxable_sales_fils: number | null;
}

const d = (v: string | null) => (v && isIsoDate(v) ? formatDate(v) : "");
const label = <T extends string>(map: Record<T, string>, v: string | null) => (v ? (map[v as T] ?? v) : "");
const aed = (fils: number | null) => (fils === null ? null : fils / 100);

export function clientExportRows(clients: ExportClient[]): Record<string, string | number | null>[] {
  return clients.map((c) => ({
    "Legal name": c.legal_name,
    "Trade name": c.trade_name ?? "",
    "Licence type": label(CLIENT_TYPE_LABELS, c.client_type),
    "Person type": label(LEGAL_FORM_LABELS, c.legal_form),
    "Trade licence no.": c.trade_license_no ?? "",
    "Licence expiry": d(c.trade_license_expiry),
    "Emirates ID": c.emirates_id_masked ?? "",
    "Emirates ID expiry": d(c.emirates_id_expiry),
    Passport: c.passport_masked ?? "",
    "Passport expiry": d(c.passport_expiry),
    "CT TRN": c.ct_trn ?? "",
    "VAT TRN": c.vat_trn ?? "",
    "Year end":
      c.financial_year_end_month && c.financial_year_end_day ? `${c.financial_year_end_day} ${MONTHS[c.financial_year_end_month - 1]}` : "",
    "Tax treatment": label(TAX_TREATMENT_LABELS, c.tax_treatment),
    "VAT period": c.vat_tax_period ?? "",
    Status: label(STATUS_LABELS, c.status),
    Owner: c.owner_name ?? "",
    "Revenue, last 12 months (AED)": aed(c.last_12m_revenue_fils),
    "Taxable sales, last 12 months (AED)": aed(c.last_12m_taxable_sales_fils),
  }));
}

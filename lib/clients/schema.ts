/**
 * Client fields: allowed values, labels and validation. Used by the forms,
 * the server actions (validation happens on the server, not only in the
 * browser) and the Excel import.
 */
import { z } from "zod";
import { parseAedToFils } from "../money";
import { daysInMonth, isIsoDate } from "../tax-rules/dates";

export const CLIENT_TYPES = ["mainland", "free_zone", "qfzp", "individual", "group_member"] as const;
export const LEGAL_FORMS = ["juridical_person", "natural_person", "foundation", "foreign_branch"] as const;
export const TAX_TREATMENTS = ["standard", "sbr", "qfzp", "exempt"] as const;
export const VAT_PERIODS = ["monthly", "quarterly"] as const;
export const CLIENT_STATUSES = ["onboarding", "active", "waiting_on_client", "not_responding", "inactive"] as const;

export type ClientStatus = (typeof CLIENT_STATUSES)[number];

export const CLIENT_TYPE_LABELS: Record<(typeof CLIENT_TYPES)[number], string> = {
  mainland: "Mainland",
  free_zone: "Free zone",
  qfzp: "Qualifying Free Zone Person",
  individual: "Individual",
  group_member: "Group member",
};

export const LEGAL_FORM_LABELS: Record<(typeof LEGAL_FORMS)[number], string> = {
  juridical_person: "Juridical person (company)",
  natural_person: "Natural person",
  foundation: "Foundation",
  foreign_branch: "Foreign branch",
};

export const TAX_TREATMENT_LABELS: Record<(typeof TAX_TREATMENTS)[number], string> = {
  standard: "Standard",
  sbr: "Small Business Relief (SBR)",
  qfzp: "Qualifying Free Zone Person (QFZP)",
  exempt: "Exempt",
};

export const STATUS_LABELS: Record<ClientStatus, string> = {
  onboarding: "Onboarding",
  active: "Active",
  waiting_on_client: "Waiting on client",
  not_responding: "Not responding",
  inactive: "Inactive",
};

export const STATUS_TONE: Record<ClientStatus, "grey" | "green" | "amber" | "red"> = {
  onboarding: "grey",
  active: "green",
  waiting_on_client: "amber",
  not_responding: "red",
  inactive: "grey",
};

export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;

export const DOC_TYPES = [
  "Trade License",
  "Emirates ID",
  "Passport",
  "MOA",
  "AOA",
  "Certificate of Incorporation",
  "Tax Registration Certificate",
  "Financial Statements",
  "Bank Statement",
  "Power of Attorney",
  "Lease Agreement / Ejari",
  "FTA Correspondence",
  "Other",
] as const;

/** UAE TRNs (VAT and Corporate Tax) are 15 digits. Spaces and dashes are ignored. */
export function normaliseTrn(value: string): string {
  return value.replace(/[\s-]/g, "");
}
export const TRN_RE = /^\d{15}$/;

const blank = (v: unknown) => (typeof v === "string" ? v.trim() : v);
const optionalText = (max = 300) =>
  z.preprocess((v) => (blank(v) === "" ? undefined : blank(v)), z.string().max(max).optional());
const optionalDate = z.preprocess(
  (v) => (blank(v) === "" ? undefined : blank(v)),
  z.string().refine(isIsoDate, "Use a real date.").optional(),
);
const optionalEnum = <T extends readonly [string, ...string[]]>(values: T) =>
  z.preprocess((v) => (blank(v) === "" ? undefined : v), z.enum(values).optional());
const optionalTrn = z.preprocess(
  (v) => (typeof v === "string" && v.trim() !== "" ? normaliseTrn(v) : undefined),
  z.string().regex(TRN_RE, "A TRN has 15 digits.").optional(),
);
const optionalAed = z.preprocess((v) => {
  if (typeof v !== "string" || v.trim() === "") return undefined;
  const fils = parseAedToFils(v);
  return fils === null ? Number.NaN : fils;
}, z.number().int("Enter an amount in AED.").min(0, "Enter an amount in AED.").optional());
const optionalMonth = z.preprocess((v) => (blank(v) === "" || v == null ? undefined : Number(v)), z.number().int().min(1).max(12).optional());
const optionalDay = z.preprocess((v) => (blank(v) === "" || v == null ? undefined : Number(v)), z.number().int().min(1).max(31).optional());

/** The client form (all tabs), as typed by staff. */
export const clientFormSchema = z
  .object({
    legal_name: z.string().trim().min(2, "Enter the legal name.").max(200),
    trade_name: optionalText(200),
    client_type: optionalEnum(CLIENT_TYPES),
    legal_form: optionalEnum(LEGAL_FORMS),
    trade_license_no: optionalText(60),
    trade_license_expiry: optionalDate,
    emirates_id_no: z.preprocess(
      (v) => (typeof v === "string" && v.trim() !== "" ? v.trim() : undefined),
      z.string().regex(/^784-?\d{4}-?\d{7}-?\d$/, "An Emirates ID looks like 784-1990-1234567-1.").optional(),
    ),
    emirates_id_expiry: optionalDate,
    passport_no: z.preprocess(
      (v) => (typeof v === "string" && v.trim() !== "" ? v.trim().toUpperCase() : undefined),
      z.string().regex(/^[A-Z0-9]{6,12}$/, "A passport number is 6 to 12 letters and digits.").optional(),
    ),
    passport_expiry: optionalDate,
    ct_trn: optionalTrn,
    vat_trn: optionalTrn,
    financial_year_end_month: optionalMonth,
    financial_year_end_day: optionalDay,
    tax_treatment: optionalEnum(TAX_TREATMENTS),
    vat_tax_period: optionalEnum(VAT_PERIODS),
    vat_period_start_month: optionalMonth,
    address: optionalText(500),
    status: z.enum(CLIENT_STATUSES).default("onboarding"),
    owner_id: z.preprocess((v) => (blank(v) === "" ? undefined : v), z.uuid().optional()),
    parent_client_id: z.preprocess((v) => (blank(v) === "" ? undefined : v), z.uuid().optional()),
    last_12m_revenue_aed: optionalAed,
    last_12m_taxable_sales_aed: optionalAed,
    notes: optionalText(4000),
  })
  .superRefine((c, ctx) => {
    if ((c.financial_year_end_month === undefined) !== (c.financial_year_end_day === undefined)) {
      ctx.addIssue({ code: "custom", path: ["financial_year_end_day"], message: "Give both the month and the day of the year end." });
    }
    if (c.financial_year_end_month && c.financial_year_end_day) {
      // 29 February is allowed (leap years)
      const max = c.financial_year_end_month === 2 ? 29 : daysInMonth(2025, c.financial_year_end_month);
      if (c.financial_year_end_day > max) {
        ctx.addIssue({ code: "custom", path: ["financial_year_end_day"], message: "That day doesn't exist in that month." });
      }
    }
    if (c.vat_tax_period && !c.vat_period_start_month) {
      ctx.addIssue({ code: "custom", path: ["vat_period_start_month"], message: "Choose the month the client's VAT periods start in." });
    }
    if (c.vat_tax_period && !c.vat_trn) {
      ctx.addIssue({ code: "custom", path: ["vat_trn"], message: "A client with VAT periods needs a VAT TRN." });
    }
  });

export type ClientForm = z.infer<typeof clientFormSchema>;

/** Converts the validated form into the JSON the create_client/update_client database functions take. */
export function toClientRecord(f: ClientForm): Record<string, string | number | null> {
  return {
    legal_name: f.legal_name,
    trade_name: f.trade_name ?? null,
    client_type: f.client_type ?? null,
    legal_form: f.legal_form ?? null,
    trade_license_no: f.trade_license_no ?? null,
    trade_license_expiry: f.trade_license_expiry ?? null,
    emirates_id_expiry: f.emirates_id_expiry ?? null,
    passport_expiry: f.passport_expiry ?? null,
    ct_trn: f.ct_trn ?? null,
    vat_trn: f.vat_trn ?? null,
    financial_year_end_month: f.financial_year_end_month ?? null,
    financial_year_end_day: f.financial_year_end_day ?? null,
    tax_treatment: f.tax_treatment ?? null,
    vat_tax_period: f.vat_tax_period ?? null,
    vat_period_start_month: f.vat_tax_period ? (f.vat_period_start_month ?? null) : null,
    address: f.address ?? null,
    status: f.status,
    owner_id: f.owner_id ?? null,
    parent_client_id: f.parent_client_id ?? null,
    last_12m_revenue_fils: f.last_12m_revenue_aed ?? null,
    last_12m_taxable_sales_fils: f.last_12m_taxable_sales_aed ?? null,
    notes: f.notes ?? null,
  };
}

export const contactSchema = z.object({
  name: z.string().trim().min(2, "Enter the contact's name.").max(120),
  role: optionalText(80),
  email: z.preprocess((v) => (blank(v) === "" ? undefined : blank(v)), z.email("Enter a valid email.").optional()),
  phone: optionalText(40),
  is_primary: z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean()),
});

/** The typed values of a form, without its files. */
export function formObject(formData: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of formData.entries()) if (typeof v === "string") out[k] = v;
  return out;
}

/** The contacts typed on "Add client" (empty rows don't count). The form checks them before going on; the save checks them again. */
export function contactsFrom(formData: FormData): { error: string } | { contacts: z.infer<typeof contactSchema>[] } {
  const names = formData.getAll("contact_name").map(String);
  const primary = String(formData.get("contact_primary") ?? "0");
  const contacts: z.infer<typeof contactSchema>[] = [];
  for (let i = 0; i < names.length; i++) {
    const name = names[i]?.trim() ?? "";
    const email = String(formData.getAll("contact_email")[i] ?? "").trim();
    if (!name && !email) continue;
    const parsed = contactSchema.safeParse({
      name,
      role: formData.getAll("contact_role")[i],
      email,
      phone: formData.getAll("contact_phone")[i],
      is_primary: String(i) === primary,
    });
    if (!parsed.success) return { error: `Contact ${i + 1}: ${parsed.error.issues[0]?.message ?? "check the details"}` };
    contacts.push(parsed.data);
  }
  if (contacts[0] && !contacts.some((c) => c.is_primary)) contacts[0].is_primary = true;
  return { contacts };
}

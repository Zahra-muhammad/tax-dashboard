/**
 * Excel import of clients: map columns to fields, turn rows into client
 * candidates (rows for the same client are merged), and flag duplicates by
 * TRN or trade licence number, inside the file and against existing clients.
 * Pure functions: no database.
 */
import { LEGAL_FORMS, TAX_TREATMENTS, CLIENT_TYPES, CLIENT_STATUSES, normaliseTrn, TRN_RE } from "../clients/schema";
import { parseAedToFils } from "../money";
import { daysInMonth } from "../tax-rules/dates";
import { parseLooseDate } from "./dates";
import type { Cell, SheetData } from "./types";

export const IMPORT_FIELDS = {
  skip: "Don't import",
  legal_name: "Client name",
  trade_name: "Trade name",
  legal_form: "Client type (person)",
  client_type: "Licence type",
  tax_treatment: "Tax treatment",
  status: "Client status",
  ct_trn: "Corporate Tax TRN",
  vat_trn: "VAT TRN",
  trade_license_no: "Trade licence number",
  trade_license_expiry: "Trade licence expiry",
  financial_year: "Tax year (e.g. JAN - DEC)",
  revenue_aed: "Revenue (AED)",
  taxable_sales_aed: "Taxable sales (AED)",
  address: "Address",
  contact_name: "Contact name",
  contact_email: "Contact email",
  contact_phone: "Contact phone",
  notes: "Notes",
} as const;

export type ImportField = keyof typeof IMPORT_FIELDS;
export const ENUM_FIELDS = ["legal_form", "client_type", "tax_treatment", "status"] as const;
export type EnumField = (typeof ENUM_FIELDS)[number];

export const ENUM_OPTIONS: Record<EnumField, readonly string[]> = {
  legal_form: LEGAL_FORMS,
  client_type: CLIENT_TYPES,
  tax_treatment: TAX_TREATMENTS,
  status: CLIENT_STATUSES,
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Best guess of the field for a column header. Staff can change every guess. */
export function suggestField(header: string): ImportField {
  const h = norm(header);
  if (/\b(client|clinet|company|customer)\b.*\bname\b|^name$/.test(h)) return "legal_name";
  if (/trade name/.test(h)) return "trade_name";
  if (/client type|legal form|entity type|person type/.test(h)) return "legal_form";
  if (/tax treatment/.test(h)) return "tax_treatment";
  if (/\bvat\b.*\btrn\b|\btrn\b.*\bvat\b/.test(h)) return "vat_trn";
  if (/\b(ct|corporate tax)\b.*\btrn\b|^trn$|tax registration number/.test(h)) return "ct_trn";
  if (/licen[cs]e (no|number|num)/.test(h)) return "trade_license_no";
  if (/licen[cs]e expir/.test(h)) return "trade_license_expiry";
  if (/tax year|financial year/.test(h)) return "financial_year";
  if (/taxable sales/.test(h)) return "taxable_sales_aed";
  if (/revenue|rvenue|turnover/.test(h)) return "revenue_aed";
  if (/address/.test(h)) return "address";
  if (/email/.test(h)) return "contact_email";
  if (/phone|mobile/.test(h)) return "contact_phone";
  if (/contact/.test(h)) return "contact_name";
  if (/remark|follow up|notes?$|nature/.test(h)) return "notes";
  return "skip";
}

/** Best guess for a value in a choice field; null = staff must choose (we never guess silently). */
export function suggestEnumValue(field: EnumField, raw: string): string | null {
  const v = norm(raw);
  switch (field) {
    case "legal_form":
      if (/juridical|company|llc|limited/.test(v)) return "juridical_person";
      if (/natural|individual/.test(v)) return "natural_person";
      if (/foundation/.test(v)) return "foundation";
      if (/branch/.test(v)) return "foreign_branch";
      return null;
    case "tax_treatment":
      if (/^sbr$|small business/.test(v)) return "sbr";
      if (/^qfzp$|qualifying free zone/.test(v)) return "qfzp";
      if (/^exempt/.test(v)) return "exempt";
      if (/^standard$/.test(v)) return "standard";
      return null; // e.g. "SRR": ask the tax team
    case "client_type":
      if (/mainland/.test(v)) return "mainland";
      if (/qfzp|qualifying/.test(v)) return "qfzp";
      if (/free ?zone|\bfz/.test(v)) return "free_zone";
      if (/individual|natural/.test(v)) return "individual";
      if (/group/.test(v)) return "group_member";
      return null;
    case "status":
      if (/not respond/.test(v)) return "not_responding";
      if (/in ?active/.test(v)) return "inactive";
      if (/waiting|awaiting/.test(v)) return "waiting_on_client";
      if (/onboard/.test(v)) return "onboarding";
      if (/^active$/.test(v)) return "active";
      return null;
  }
}

/** "JAN - DEC" -> year end 31 December. February means its last day (stored as 29, used as 28 or 29). */
export function parseFinancialYear(value: Cell): { month: number; day: number } | null {
  if (value === null) return null;
  const text = String(value).toLowerCase();
  const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const found = [...text.matchAll(/jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec/g)].map((m) => months.indexOf(m[0]) + 1);
  const end = found.at(-1);
  if (!end) return null;
  return { month: end, day: end === 2 ? 29 : daysInMonth(2025, end) };
}

export interface ImportClientRecord {
  legal_name: string;
  trade_name: string | null;
  legal_form: string | null;
  client_type: string | null;
  tax_treatment: string | null;
  status: string | null;
  ct_trn: string | null;
  vat_trn: string | null;
  trade_license_no: string | null;
  trade_license_expiry: string | null;
  financial_year_end_month: number | null;
  financial_year_end_day: number | null;
  last_12m_revenue_fils: number | null;
  last_12m_taxable_sales_fils: number | null;
  address: string | null;
  notes: string | null;
}

export interface ImportContact {
  name: string;
  email: string | null;
  phone: string | null;
  is_primary: boolean;
}

export type CandidateStatus = "new" | "duplicate" | "possible_duplicate" | "invalid";

export interface Candidate {
  key: string;
  client: ImportClientRecord;
  contacts: ImportContact[];
  rowNumbers: number[];
  status: CandidateStatus;
  messages: string[];
}

export interface ExistingClient {
  id: string;
  legal_name: string;
  ct_trn: string | null;
  vat_trn: string | null;
  trade_license_no: string | null;
}

export type ColumnMapping = ImportField[]; // one per column
export type ValueMaps = Partial<Record<EnumField, Record<string, string | null>>>;

const text = (c: Cell | undefined): string | null => {
  if (c === null || c === undefined) return null;
  const t = String(c).trim();
  return t === "" ? null : t;
};

function aedToFils(c: Cell | undefined): number | null {
  if (c === null || c === undefined) return null;
  if (typeof c === "number") return Number.isFinite(c) && c >= 0 ? Math.round(c * 100) : null;
  const fils = parseAedToFils(String(c));
  return fils !== null && fils >= 0 ? fils : null;
}

const normName = (name: string) => name.toLowerCase().replace(/\b(llc|l\.l\.c|fze|fzco|fz-llc|limited|ltd|est)\b/g, "").replace(/[^a-z0-9]/g, "");

/** Distinct values found in the columns mapped to choice fields (for the value-mapping step). */
export function distinctEnumValues(sheet: SheetData, mapping: ColumnMapping): Partial<Record<EnumField, string[]>> {
  const out: Partial<Record<EnumField, string[]>> = {};
  mapping.forEach((field, col) => {
    if (!(ENUM_FIELDS as readonly string[]).includes(field)) return;
    const set = new Set<string>();
    for (const r of sheet.rows) {
      const v = text(r.cells[col]);
      if (v) set.add(v);
    }
    out[field as EnumField] = [...set].sort();
  });
  return out;
}

export function defaultValueMaps(values: Partial<Record<EnumField, string[]>>): ValueMaps {
  const maps: ValueMaps = {};
  for (const field of ENUM_FIELDS) {
    const list = values[field];
    if (!list) continue;
    maps[field] = Object.fromEntries(list.map((v) => [v, suggestEnumValue(field, v)]));
  }
  return maps;
}

/** Turns mapped rows into client candidates, merging rows that are the same client. */
export function buildCandidates(sheet: SheetData, mapping: ColumnMapping, valueMaps: ValueMaps): Candidate[] {
  const byKey = new Map<string, Candidate>();
  const order: string[] = [];

  for (const row of sheet.rows) {
    const get = (field: ImportField): Cell | undefined => {
      const col = mapping.indexOf(field);
      return col >= 0 ? row.cells[col] : undefined;
    };
    const messages: string[] = [];
    const name = text(get("legal_name"));
    const enumValue = (field: EnumField): string | null => {
      const raw = text(get(field));
      if (!raw) return null;
      const mapped = valueMaps[field]?.[raw];
      return mapped === undefined ? suggestEnumValue(field, raw) : mapped;
    };
    const trn = (field: "ct_trn" | "vat_trn"): string | null => {
      const raw = text(get(field));
      if (!raw) return null;
      const n = normaliseTrn(raw);
      if (!TRN_RE.test(n)) {
        messages.push(`Row ${row.rowNumber}: "${raw}" is not a valid ${field === "ct_trn" ? "CT" : "VAT"} TRN (15 digits), left empty.`);
        return null;
      }
      return n;
    };
    const fy = parseFinancialYear(get("financial_year") ?? null);
    const expiryRaw = get("trade_license_expiry");
    const expiry = parseLooseDate(expiryRaw ?? null);
    if (expiryRaw !== undefined && expiryRaw !== null && !expiry) messages.push(`Row ${row.rowNumber}: couldn't read the licence expiry date "${String(expiryRaw)}".`);

    const client: ImportClientRecord = {
      legal_name: name ?? "",
      trade_name: text(get("trade_name")),
      legal_form: enumValue("legal_form"),
      client_type: enumValue("client_type"),
      tax_treatment: enumValue("tax_treatment"),
      status: enumValue("status"),
      ct_trn: trn("ct_trn"),
      vat_trn: trn("vat_trn"),
      trade_license_no: text(get("trade_license_no")),
      trade_license_expiry: expiry,
      financial_year_end_month: fy?.month ?? null,
      financial_year_end_day: fy?.day ?? null,
      last_12m_revenue_fils: aedToFils(get("revenue_aed")),
      last_12m_taxable_sales_fils: aedToFils(get("taxable_sales_aed")),
      address: text(get("address")),
      // several columns can feed the notes (e.g. "Nature of Amendment" and "Remarks")
      notes:
        mapping
          .map((f, col) => (f === "notes" ? text(row.cells[col]) : null))
          .filter((v): v is string => v !== null)
          .join(" · ") || null,
    };
    const contactName = text(get("contact_name"));
    const contact: ImportContact | null =
      contactName || text(get("contact_email"))
        ? { name: contactName ?? "Main contact", email: text(get("contact_email")), phone: text(get("contact_phone")), is_primary: true }
        : null;

    const key = client.ct_trn
      ? `ct:${client.ct_trn}`
      : client.vat_trn
        ? `vat:${client.vat_trn}`
        : client.trade_license_no
          ? `lic:${client.trade_license_no.toLowerCase()}`
          : `name:${normName(client.legal_name)}`;

    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, {
        key,
        client,
        contacts: contact ? [contact] : [],
        rowNumbers: [row.rowNumber],
        status: client.legal_name ? "new" : "invalid",
        messages: client.legal_name ? messages : [...messages, `Row ${row.rowNumber}: no client name.`],
      });
      order.push(key);
      continue;
    }
    // same client on several rows: keep the first value, fill gaps from later rows
    existing.rowNumbers.push(row.rowNumber);
    existing.messages.push(...messages);
    if (key.startsWith("ct:") || key.startsWith("vat:") || key.startsWith("lic:")) {
      if (client.legal_name && normName(client.legal_name) !== normName(existing.client.legal_name)) {
        existing.status = "duplicate";
        existing.messages.push(
          `Duplicate in the file: rows ${existing.rowNumbers.join(", ")} share the same ${key.startsWith("lic:") ? "licence number" : "TRN"} but have different names ("${existing.client.legal_name}" and "${client.legal_name}").`,
        );
      }
    }
    for (const k of Object.keys(client) as (keyof ImportClientRecord)[]) {
      if (existing.client[k] === null || existing.client[k] === "") {
        (existing.client as unknown as Record<string, unknown>)[k] = client[k];
      }
    }
    if (contact && !existing.contacts.some((c) => c.email === contact.email)) {
      existing.contacts.push({ ...contact, is_primary: existing.contacts.length === 0 });
    }
  }
  return order.map((k) => byKey.get(k) as Candidate);
}

/** Flags candidates whose TRN or licence number already belongs to a client in the app. */
export function checkAgainstExisting(candidates: Candidate[], existing: ExistingClient[]): Candidate[] {
  const byCt = new Map(existing.filter((e) => e.ct_trn).map((e) => [e.ct_trn as string, e]));
  const byVat = new Map(existing.filter((e) => e.vat_trn).map((e) => [e.vat_trn as string, e]));
  const byLic = new Map(existing.filter((e) => e.trade_license_no).map((e) => [(e.trade_license_no as string).toLowerCase(), e]));
  const byName = new Map(existing.map((e) => [normName(e.legal_name), e]));

  return candidates.map((cand) => {
    const c = { ...cand, messages: [...cand.messages] };
    if (c.status === "invalid") return c;
    const hit =
      (c.client.ct_trn && byCt.get(c.client.ct_trn) && { what: "CT TRN", client: byCt.get(c.client.ct_trn) }) ||
      (c.client.vat_trn && byVat.get(c.client.vat_trn) && { what: "VAT TRN", client: byVat.get(c.client.vat_trn) }) ||
      (c.client.trade_license_no &&
        byLic.get(c.client.trade_license_no.toLowerCase()) && { what: "trade licence number", client: byLic.get(c.client.trade_license_no.toLowerCase()) });
    if (hit && hit.client) {
      c.status = "duplicate";
      c.messages.push(`Duplicate: this ${hit.what} already belongs to "${hit.client.legal_name}". It won't be imported.`);
      return c;
    }
    const sameName = byName.get(normName(c.client.legal_name));
    if (sameName && c.status === "new") {
      c.status = "possible_duplicate";
      c.messages.push(`A client called "${sameName.legal_name}" already exists. Check it isn't the same company.`);
    }
    return c;
  });
}

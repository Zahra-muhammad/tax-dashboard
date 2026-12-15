/**
 * Excel import of clients: map columns to fields, turn rows into client
 * candidates (rows for the same client are merged), and flag duplicates by
 * TRN or trade licence number, inside the file and against existing clients.
 * Pure functions: no database.
 */
import { LEGAL_FORMS, TAX_TREATMENTS, CLIENT_TYPES, CLIENT_STATUSES, normaliseTrn, TRN_RE } from "../clients/schema";
import { parseAedToFils } from "../money";
import { daysInMonth, formatDate } from "../tax-rules/dates";
import { parseLooseDate } from "./dates";
import type { Cell, SheetData } from "./types";
import { mergeWork, parseVatPeriod, splitServices, suggestOwner, suggestService, suggestWorkState, WORK_STATES, type ImportWork, type WorkState } from "./work";

export const IMPORT_FIELDS = {
  skip: "Leave out",
  extra: "Keep in the client's notes",
  legal_name: "Company name (the client)",
  trade_name: "Trade name",
  legal_form: "Legal form (company, person, branch)",
  client_type: "Licence type (mainland, free zone)",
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
  contact_name: "Contact person",
  contact_email: "Contact email",
  contact_phone: "Contact phone",
  vat_period: "VAT period (e.g. Quarterly, Feb)",
  owner: "Account owner",
  services: "Service(s)",
  work_status: "Work status",
  event_date: "Date the deadline counts from",
  work_deadline: "Legal deadline",
  notes: "Notes",
} as const;

export type ImportField = keyof typeof IMPORT_FIELDS;
/** Columns whose words a person matches to the app's own choices. */
export const ENUM_FIELDS = ["legal_form", "client_type", "tax_treatment", "status", "services", "work_status", "owner"] as const;
export type EnumField = (typeof ENUM_FIELDS)[number];

/** The fixed choices; services and staff come from the database (ImportLookups). */
export const ENUM_OPTIONS: Record<Exclude<EnumField, "services" | "owner">, readonly string[]> = {
  legal_form: LEGAL_FORMS,
  client_type: CLIENT_TYPES,
  tax_treatment: TAX_TREATMENTS,
  status: CLIENT_STATUSES,
  work_status: WORK_STATES,
};

export interface ImportLookups {
  services: { code: string; name: string; shortName: string }[];
  staff: { value: string; label: string }[];
}
const NO_LOOKUPS: ImportLookups = { services: [], staff: [] };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Best guess of the field for a column header. Staff can change every guess. */
export function suggestField(header: string): ImportField {
  const h = norm(header);
  if (/email/.test(h)) return "contact_email";
  if (/phone|mobile/.test(h)) return "contact_phone";
  if (/\bcontact\b|^(contact )?person( name)?$/.test(h)) return "contact_name";
  if (/\b(client|clinet|company|customer)\b.*\bname\b|^name$|^(company|business|entity|legal name|client|clinet|customer)$/.test(h)) return "legal_name";
  if (/trade name/.test(h)) return "trade_name";
  // an invoice's or a payment's own status is never the work's status
  if (/\binvoice\b|\bpayment\b/.test(h)) return "skip";
  if (/client status/.test(h)) return "status";
  if (/follow up/.test(h)) return "notes";
  if (/(account|staff|client) (owner|manager)|^owner$|assigned to|responsible|handled by|^staff( member)?$/.test(h)) return "owner";
  // "VAT Period: Quarterly" and "VAT Stagger: Feb/May/Aug/Nov" are read together
  if (/\bvat\b.*\bperiod\b|\bstagger\b/.test(h)) return "vat_period";
  if (/^services?\b|\bservices? (code|type)/.test(h)) return "services";
  if (/incorporation|cessation|deadline counts from|event date/.test(h)) return "event_date";
  if (/\bdue date\b|legal deadline|last date to apply/.test(h)) return "work_deadline";
  if (/work status|deregistration status|^status$|^status submission$/.test(h)) return "work_status";
  if (/client type|legal form|entity type|person type/.test(h)) return "legal_form";
  if (/tax treatment/.test(h)) return "tax_treatment";
  if (/\bvat\b.*\btrn\b|\btrn\b.*\bvat\b/.test(h)) return "vat_trn";
  if (/\b(ct|corporate tax)\b.*\btrn\b|^trn$|tax registration number/.test(h)) return "ct_trn";
  if (/licen[cs]e (no|number|num)/.test(h)) return "trade_license_no";
  if (/licen[cs]e type/.test(h)) return "client_type";
  if (/licen[cs]e expir/.test(h)) return "trade_license_expiry";
  if (/tax year|financial year/.test(h)) return "financial_year";
  if (/taxable sales/.test(h)) return "taxable_sales_aed";
  if (/revenue|rvenue|turnover/.test(h)) return "revenue_aed";
  if (/address/.test(h)) return "address";
  if (/remark|follow up|notes?$|nature/.test(h)) return "notes";
  return "skip";
}

/** "Al Noor Trading LLC" is a company; "Fatima Benali" is a person. */
const COMPANY_WORDS = /\b(llc|l l c|fze|fzco|fz|ltd|limited|plc|inc|est|establishment|trading|group|holding|holdings|company|co|corp|contracting|services|solutions|consultancy|partners)\b/i;
const companyShare = (values: string[]) => (values.length === 0 ? 0 : values.filter((v) => COMPANY_WORDS.test(v.replace(/[^a-z0-9]+/gi, " "))).length / values.length);
const serialColumn = (h: string) => /^(sr|s|serial|row)?\s*(no|number|num)?$|^#$/.test(norm(h)) || norm(h) === "";

/**
 * The guesses for a whole sheet: each heading (suggestField), then what the values say.
 * - Two name columns ("Company" and "Client"): the one with companies is the client, a column of
 *   people next to it is the contact person.
 * - A plain "Status" column of Active / Inactive is the client's status, not the work's.
 * - A "Client type" column whose words aren't legal forms (Trading, Services) is kept in the notes.
 * - Every other column with something in it is kept in the client's notes under its heading
 *   ("Emirate: Ajman"), so nothing in the file is lost and nobody has to decide about it.
 */
export function suggestMapping(sheet: SheetData): ColumnMapping {
  const values = (col: number) => sheet.rows.map((r) => text(r.cells[col])).filter((v): v is string => v !== null);
  const mapping: ImportField[] = sheet.headers.map(suggestField);

  const names = mapping.flatMap((f, col) => (f === "legal_name" ? [col] : []));
  if (names.length > 1) {
    const score = (col: number) => companyShare(values(col)) * 2 + (/company|business|entity|legal/.test(norm(sheet.headers[col] ?? "")) ? 1 : 0);
    const best = names.reduce((a, b) => (score(b) > score(a) ? b : a));
    for (const col of names) {
      if (col === best) continue;
      mapping[col] = !mapping.includes("contact_name") && companyShare(values(col)) < 0.3 ? "contact_name" : "extra";
    }
  }

  mapping.forEach((field, col) => {
    const found = [...new Set(values(col))];
    if (field === "work_status" && norm(sheet.headers[col] ?? "") === "status" && found.length > 0) {
      const clientWords = found.filter((v) => suggestEnumValue("status", v) !== null).length;
      if (clientWords * 2 >= found.length) mapping[col] = "status";
    }
    // "Client Type: Trading / Services" is an industry, not a legal form: keep the words in the notes
    if ((field === "legal_form" || field === "client_type") && found.filter((v) => suggestEnumValue(field, v) !== null).length * 2 < found.length) mapping[col] = "extra";
    if (field === "skip" && found.length > 0 && !serialColumn(sheet.headers[col] ?? "") && !/\binvoice\b|\bpayment\b/.test(norm(sheet.headers[col] ?? ""))) mapping[col] = "extra";
  });
  return mapping;
}

/** Best guess for a value in a choice field; null = staff must choose (we never guess silently). */
export function suggestEnumValue(field: EnumField, raw: string, lookups: ImportLookups = NO_LOOKUPS): string | null {
  const v = norm(raw);
  switch (field) {
    case "services":
      return suggestService(raw, lookups.services);
    case "work_status":
      return suggestWorkState(raw);
    case "owner":
      return suggestOwner(raw, lookups.staff);
    case "legal_form":
      // "Branch of foreign company" is a branch, not a company: the branch is checked first
      if (/branch/.test(v)) return "foreign_branch";
      if (/foundation/.test(v)) return "foundation";
      // a sole establishment has no legal personality of its own: its owner is the person
      if (/natural|individual|\bsole\b/.test(v)) return "natural_person";
      if (/juridical|company|llc|limited|\bltd\b|\bfze\b|\bfzco\b|\bfz\b|free zone establishment|pjsc|\bpsc\b|\bplc\b|\binc\b|corporation/.test(v)) return "juridical_person";
      return null;
    case "tax_treatment":
      if (/^sbr$|small business/.test(v)) return "sbr";
      if (/^qfzp$|qualifying free zone/.test(v)) return "qfzp";
      if (/^exempt/.test(v)) return "exempt";
      if (/^standard$/.test(v)) return "standard";
      return null; // e.g. "SRR": ask the tax team
    case "client_type":
      if (/main ?land/.test(v)) return "mainland";
      if (/qfzp|qualifying/.test(v)) return "qfzp";
      if (/free ?zone|\bfz/.test(v)) return "free_zone";
      if (/individual|natural/.test(v)) return "individual";
      if (/group/.test(v)) return "group_member";
      return null;
    case "status":
      if (/not respond/.test(v)) return "not_responding";
      if (/in ?active/.test(v)) return "inactive";
      if (/waiting|awaiting|pending/.test(v)) return "waiting_on_client";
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
  vat_tax_period: "monthly" | "quarterly" | null;
  vat_period_start_month: number | null;
  owner_id: string | null;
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
  /** "CTR TY 24: rows 2, 9" for each sheet the client is on */
  from: string[];
  /** the client's services and open work, one entry per service */
  work: ImportWork[];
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
      // one cell can name several services ("CTR Filing/ CT DEREGISTRATION")
      if (v) for (const part of field === "services" ? splitServices(v) : [v]) set.add(part);
    }
    out[field as EnumField] = [...set].sort();
  });
  return out;
}

export function defaultValueMaps(values: Partial<Record<EnumField, string[]>>, lookups: ImportLookups = NO_LOOKUPS): ValueMaps {
  const maps: ValueMaps = {};
  for (const field of ENUM_FIELDS) {
    const list = values[field];
    if (!list) continue;
    maps[field] = Object.fromEntries(list.map((v) => [v, suggestEnumValue(field, v, lookups)]));
  }
  return maps;
}

/** A sheet about one kind of work ("CT Registration"): its rows need no service column. */
export function suggestSheetService(sheet: SheetData, mapping: ColumnMapping, lookups: ImportLookups): string | null {
  if (mapping.includes("services")) return null;
  // the tracker's yearly return sheets are called "CTR TY 25"
  return suggestService(sheet.name, lookups.services);
}

/**
 * Turns mapped rows into client candidates, merging rows that are the same client.
 * `sheetService` = the service every row of this sheet is about, when there is no service column.
 */
export function buildCandidates(sheet: SheetData, mapping: ColumnMapping, valueMaps: ValueMaps, sheetService: string | null = null): Candidate[] {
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
    const vatPeriod = parseVatPeriod(
      mapping
        .map((f, col) => (f === "vat_period" ? text(row.cells[col]) : null))
        .filter((v): v is string => v !== null)
        .join(" ") || null,
    );
    if (vatPeriod && "unclear" in vatPeriod) messages.push(`Row ${row.rowNumber}: couldn't read the VAT period "${vatPeriod.unclear}". Write Monthly, or Quarterly with its first month (Quarterly, Feb).`);
    const vat = vatPeriod && !("unclear" in vatPeriod) ? vatPeriod : null;

    // the row's services: its own column, or the service the whole sheet is about
    const codes: string[] = [];
    const servicesRaw = text(get("services"));
    for (const part of servicesRaw ? splitServices(servicesRaw) : []) {
      const code = valueMaps.services?.[part];
      if (code) codes.push(code);
      else messages.push(`Row ${row.rowNumber}: no service chosen for "${part}", so it isn't set up.`);
    }
    if (!servicesRaw && sheetService && !mapping.includes("services")) codes.push(sheetService);
    const stateRaw = text(get("work_status"));
    const state = stateRaw ? ((valueMaps.work_status?.[stateRaw] ?? null) as WorkState | null) : "open";
    if (codes.length > 0 && state === null) messages.push(`Row ${row.rowNumber}: no choice made for the status "${stateRaw}", so its work isn't set up.`);
    const work: ImportWork[] =
      state === null ? [] : codes.map((code) => ({ code, state, event_date: parseLooseDate(get("event_date") ?? null), deadline: parseLooseDate(get("work_deadline") ?? null) }));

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
      vat_tax_period: vat?.period ?? null,
      vat_period_start_month: vat?.startMonth ?? null,
      owner_id: enumValue("owner"),
      address: text(get("address")),
      // several columns can feed the notes (e.g. "Nature of Amendment" and "Remarks")
      // and the columns the app has no box for keep their heading: "Emirate: Ajman"
      notes:
        mapping
          .map((f, col) => {
            const value = text(row.cells[col]);
            if (!value) return null;
            if (f === "notes") return value;
            const heading = (sheet.headers[col] ?? "").replace(/\s*\*\s*$/, "") || `Column ${col + 1}`;
            if (f === "extra") return `${heading}: ${value}`;
            // the app keeps no incorporation date on the client: it is used for the work AND kept here
            const date = f === "event_date" && /incorporat/i.test(heading) ? parseLooseDate(row.cells[col] ?? null) : null;
            return date ? `${heading}: ${formatDate(date)}` : null;
          })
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
        from: [],
        work,
        status: client.legal_name ? "new" : "invalid",
        messages: client.legal_name ? messages : [...messages, `Row ${row.rowNumber}: no client name.`],
      });
      order.push(key);
      continue;
    }
    // same client on several rows: keep the first value, fill gaps from later rows
    existing.rowNumbers.push(row.rowNumber);
    existing.work = mergeWork([...existing.work, ...work]);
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
  return order.map((k) => {
    const c = byKey.get(k) as Candidate;
    return { ...c, work: mergeWork(c.work), from: [`${sheet.name}: ${c.rowNumbers.length === 1 ? "row" : "rows"} ${c.rowNumbers.join(", ")}`] };
  });
}

const hasId = (c: ImportClientRecord) => Boolean(c.ct_trn || c.vat_trn || c.trade_license_no);

/**
 * The same client on several sheets becomes one: by TRN or licence number, or by name when one of
 * the two has no number. Two clients with the same name and DIFFERENT numbers stay apart.
 */
export function mergeCandidates(lists: readonly Candidate[][]): Candidate[] {
  const out: Candidate[] = [];
  for (const [i, list] of lists.entries()) {
    for (const c of list) {
      const same = i === 0 || c.status === "invalid" ? undefined : sameClient(out, c);
      if (!same) {
        // a name that is its own key can only be used once in the list
        out.push({ ...c, key: out.some((o) => o.key === c.key) ? `${c.key}#${i}` : c.key });
        continue;
      }
      for (const k of Object.keys(c.client) as (keyof ImportClientRecord)[]) {
        if (same.client[k] === null || same.client[k] === "") (same.client as unknown as Record<string, unknown>)[k] = c.client[k];
      }
      if (c.client.notes && same.client.notes && !same.client.notes.includes(c.client.notes)) same.client.notes = `${same.client.notes} · ${c.client.notes}`;
      for (const contact of c.contacts) if (!same.contacts.some((x) => x.email === contact.email)) same.contacts.push({ ...contact, is_primary: same.contacts.length === 0 });
      same.work = mergeWork([...same.work, ...c.work]);
      same.from.push(...c.from);
      same.messages.push(...c.messages);
      if (c.status === "duplicate") same.status = "duplicate";
    }
  }
  return out;
}

function sameClient(list: Candidate[], c: Candidate): Candidate | undefined {
  const byId = list.find(
    (o) =>
      (c.client.ct_trn && o.client.ct_trn === c.client.ct_trn) ||
      (c.client.vat_trn && o.client.vat_trn === c.client.vat_trn) ||
      (c.client.trade_license_no && o.client.trade_license_no?.toLowerCase() === c.client.trade_license_no.toLowerCase()),
  );
  if (byId) return byId;
  const named = list.filter((o) => o.status !== "invalid" && normName(o.client.legal_name) === normName(c.client.legal_name));
  return named.length === 1 && named[0] && (!hasId(c.client) || !hasId(named[0].client)) ? named[0] : undefined;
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

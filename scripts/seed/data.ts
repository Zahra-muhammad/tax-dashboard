/**
 * Builds the DEMO data as plain rows. Clearly fake: invented company names,
 * ".test" email addresses (which can never receive mail), made-up numbers.
 * Dates are relative to "today" so the demo always looks current.
 * Legal deadlines are worked out with the real deadline function and the real
 * tax_rules rows, never typed in.
 */
import { randomUUID } from "node:crypto";
import { maskEmiratesId, maskPassport } from "../../lib/mask";
import { vatHalfUp } from "../../lib/money";
import { addDays, addMonths, daysInMonth, isoDate, type IsoDate, type WorkingCalendar, UAE_WEEKEND } from "../../lib/tax-rules/dates";
import { computeLegalDeadline, type DeadlineRuleType } from "../../lib/tax-rules/deadlines";
import { intValue, ruleInForce, type TaxRule } from "../../lib/tax-rules/rules";
import { DEMO_COMPANY_ADDRESS, DEMO_COMPANY_TRN } from "./demo-company";
import type { Row } from "./sql";

export interface DemoUsers {
  admin: string;
  head: string;
  staff: readonly [string, string, string];
}

export interface ServiceInfo {
  id: string;
  code: string;
  stages: string[];
  ruleType: DeadlineRuleType;
  taxRuleKey: string | null;
}

export interface ChecklistInfo {
  id: string;
  kind: "document" | "information";
  label: string;
  required: boolean;
  sort_order: number;
}

export interface DemoContext {
  today: IsoDate;
  users: DemoUsers;
  services: Map<string, ServiceInfo>; // by code
  checklist: Map<string, ChecklistInfo[]>; // by service id
  rules: TaxRule[];
  holidays: ReadonlySet<string>;
}

export interface ProposalFinal {
  id: string;
  status: string;
  sent_at: string | null;
  accepted_at: string | null;
  rejected_at: string | null;
  approved_by: string | null;
  approved_at: string | null;
}

export interface DemoData {
  clients: Row[];
  client_identity: Row[];
  client_contacts: Row[];
  client_documents: Row[];
  communications: Row[];
  recurrences: Row[];
  tasks: Row[];
  task_checklist: Row[];
  task_comments: Row[];
  proposals: Row[];
  proposal_lines: Row[];
  proposal_finals: ProposalFinal[];
  invoices: Row[];
  payments: Row[];
  einvoicing_engagements: Row[];
  notifications: Row[];
  email_outbox: { id: string; to: string[]; subject: string; html: string; client_id: string }[];
  /** demo-only settings values (seed:reset puts them back to empty) */
  settings: Record<string, unknown>;
}

// Demo-only operational settings. Not FinApt's real figures.
export const DEMO_SETTINGS = {
  min_fee_for_approval_fils: 100_000, // AED 1,000
  invoice_payment_days: 30,
  proposal_validity_days: 30,
  // a tax invoice can't be issued without FinApt's address and TRN: made-up ones for the
  // demo invoices, only where none is set yet (FinApt's real details go in Settings → General)
  company_address: DEMO_COMPANY_ADDRESS,
  company_trn: DEMO_COMPANY_TRN,
} as const;

type ClientType = "mainland" | "free_zone" | "qfzp" | "individual" | "group_member";
type LegalForm = "juridical_person" | "natural_person" | "foundation" | "foreign_branch";
type Treatment = "standard" | "sbr" | "qfzp" | "exempt";
type ClientStatus = "onboarding" | "active" | "waiting_on_client" | "not_responding" | "inactive";

interface ClientSpec {
  name: string;
  type: ClientType;
  form: LegalForm;
  treatment: Treatment;
  fye: readonly [number, number];
  vat: null | { period: "monthly" | "quarterly"; start: number };
  status: ClientStatus;
  revenueAed: number;
  taxableSalesAed?: number;
  parent?: string;
  licenceExpiresInDays?: number;
  eidExpiresInDays?: number;
  passportExpiresInDays?: number;
  ctReturn?: boolean; // has a yearly CT return repeat
}

const DEC: readonly [number, number] = [12, 31];
const MAR: readonly [number, number] = [3, 31];
const JUN: readonly [number, number] = [6, 30];
const SEP: readonly [number, number] = [9, 30];
const Q1 = { period: "quarterly", start: 1 } as const;
const Q2 = { period: "quarterly", start: 2 } as const;
const Q3 = { period: "quarterly", start: 3 } as const;
const MONTHLY = { period: "monthly", start: 1 } as const;

const CLIENTS: ClientSpec[] = [
  { name: "Al Noor Trading LLC", type: "mainland", form: "juridical_person", treatment: "standard", fye: DEC, vat: Q1, status: "active", revenueAed: 8_400_000, ctReturn: true },
  { name: "Marina Foods FZE", type: "free_zone", form: "juridical_person", treatment: "qfzp", fye: DEC, vat: Q2, status: "active", revenueAed: 12_750_000, ctReturn: true },
  { name: "Desert Rose Interiors LLC", type: "mainland", form: "juridical_person", treatment: "sbr", fye: DEC, vat: Q3, status: "active", revenueAed: 1_950_000, ctReturn: true, licenceExpiresInDays: 12 },
  { name: "Gulf Horizon Logistics LLC", type: "mainland", form: "juridical_person", treatment: "standard", fye: DEC, vat: MONTHLY, status: "active", revenueAed: 64_000_000, ctReturn: true },
  { name: "Palm Crest Real Estate LLC", type: "mainland", form: "juridical_person", treatment: "standard", fye: MAR, vat: Q1, status: "active", revenueAed: 22_300_000, ctReturn: true },
  { name: "Silverline Technologies FZ-LLC", type: "free_zone", form: "juridical_person", treatment: "qfzp", fye: DEC, vat: Q2, status: "active", revenueAed: 5_600_000, ctReturn: true },
  { name: "Oasis Medical Supplies LLC", type: "mainland", form: "juridical_person", treatment: "standard", fye: JUN, vat: Q3, status: "active", revenueAed: 31_000_000, ctReturn: true },
  { name: "Blue Lagoon Hospitality LLC", type: "mainland", form: "juridical_person", treatment: "standard", fye: DEC, vat: MONTHLY, status: "active", revenueAed: 47_500_000, ctReturn: true },
  { name: "Falcon Peak Engineering LLC", type: "mainland", form: "juridical_person", treatment: "standard", fye: SEP, vat: Q1, status: "waiting_on_client", revenueAed: 9_100_000, ctReturn: true },
  { name: "Emirates Spice Traders LLC", type: "mainland", form: "juridical_person", treatment: "standard", fye: DEC, vat: Q2, status: "active", revenueAed: 4_200_000, ctReturn: true },
  { name: "Creekside Auto Parts LLC", type: "mainland", form: "juridical_person", treatment: "sbr", fye: DEC, vat: Q3, status: "active", revenueAed: 1_400_000, ctReturn: true, eidExpiresInDays: 20 },
  // close to the VAT registration threshold (AED 375,000 in 12 months): not VAT-registered yet
  { name: "Jumeirah Bloom Florists LLC", type: "mainland", form: "juridical_person", treatment: "sbr", fye: DEC, vat: null, status: "active", revenueAed: 352_000, taxableSalesAed: 352_000, ctReturn: true },
  { name: "Al Waha Consulting FZE", type: "free_zone", form: "juridical_person", treatment: "standard", fye: DEC, vat: Q1, status: "onboarding", revenueAed: 2_900_000 },
  { name: "Seabreeze Marine Services LLC", type: "mainland", form: "juridical_person", treatment: "standard", fye: MAR, vat: Q2, status: "active", revenueAed: 15_800_000, ctReturn: true },
  { name: "Golden Dune Events LLC", type: "mainland", form: "juridical_person", treatment: "sbr", fye: DEC, vat: null, status: "active", revenueAed: 610_000, taxableSalesAed: 410_000, ctReturn: true },
  { name: "Starlight Media FZ-LLC", type: "free_zone", form: "juridical_person", treatment: "standard", fye: DEC, vat: null, status: "onboarding", revenueAed: 0 },
  { name: "Harbour Point Shipping LLC", type: "mainland", form: "juridical_person", treatment: "standard", fye: DEC, vat: MONTHLY, status: "active", revenueAed: 88_000_000, ctReturn: true },
  { name: "Cedar & Stone Contracting LLC", type: "mainland", form: "juridical_person", treatment: "standard", fye: JUN, vat: Q1, status: "not_responding", revenueAed: 6_700_000, ctReturn: true },
  // Small Business Relief client close to AED 3,000,000 revenue
  { name: "Lumen Education Centre LLC", type: "mainland", form: "juridical_person", treatment: "sbr", fye: DEC, vat: Q2, status: "active", revenueAed: 2_850_000, ctReturn: true },
  { name: "Zenith Fitness Clubs LLC", type: "mainland", form: "juridical_person", treatment: "standard", fye: DEC, vat: Q3, status: "active", revenueAed: 3_800_000, ctReturn: true },
  { name: "Aurora Textiles FZE", type: "free_zone", form: "juridical_person", treatment: "qfzp", fye: DEC, vat: Q1, status: "active", revenueAed: 18_200_000, ctReturn: true, licenceExpiresInDays: 25 },
  { name: "Mirage Beauty Lounge LLC", type: "mainland", form: "juridical_person", treatment: "sbr", fye: DEC, vat: null, status: "onboarding", revenueAed: 260_000 },
  { name: "Northgate Holdings LLC", type: "mainland", form: "juridical_person", treatment: "standard", fye: DEC, vat: Q1, status: "active", revenueAed: 240_000_000, ctReturn: true },
  { name: "Northgate Retail LLC", type: "group_member", form: "juridical_person", treatment: "standard", fye: DEC, vat: Q1, status: "active", revenueAed: 96_000_000, parent: "Northgate Holdings LLC", ctReturn: true },
  { name: "Northgate Properties LLC", type: "group_member", form: "juridical_person", treatment: "standard", fye: DEC, vat: Q1, status: "active", revenueAed: 41_000_000, parent: "Northgate Holdings LLC", ctReturn: true },
  { name: "Saffron Kitchen Restaurants LLC", type: "mainland", form: "juridical_person", treatment: "standard", fye: DEC, vat: MONTHLY, status: "active", revenueAed: 7_300_000, ctReturn: true },
  { name: "Coral Reef Diving Centre LLC", type: "mainland", form: "juridical_person", treatment: "sbr", fye: DEC, vat: null, status: "waiting_on_client", revenueAed: 450_000 },
  { name: "Pinnacle Legal Consultants LLC", type: "mainland", form: "juridical_person", treatment: "standard", fye: MAR, vat: Q3, status: "active", revenueAed: 11_000_000, ctReturn: true },
  { name: "Crescent Moon Jewellery LLC", type: "mainland", form: "juridical_person", treatment: "standard", fye: DEC, vat: Q2, status: "active", revenueAed: 26_400_000, ctReturn: true },
  { name: "Sandstone Printing Press LLC", type: "mainland", form: "juridical_person", treatment: "standard", fye: DEC, vat: Q1, status: "inactive", revenueAed: 900_000 },
  { name: "Riverside Pharmacy LLC", type: "mainland", form: "juridical_person", treatment: "standard", fye: DEC, vat: Q3, status: "active", revenueAed: 5_100_000, ctReturn: true, passportExpiresInDays: 18 },
  { name: "Atlas Freight Forwarding FZCO", type: "free_zone", form: "juridical_person", treatment: "qfzp", fye: DEC, vat: Q2, status: "active", revenueAed: 33_000_000, ctReturn: true },
  { name: "Bright Path Recruitment LLC", type: "mainland", form: "juridical_person", treatment: "standard", fye: DEC, vat: null, status: "not_responding", revenueAed: 0 },
  { name: "Velvet Dates Company LLC", type: "mainland", form: "juridical_person", treatment: "sbr", fye: DEC, vat: Q3, status: "active", revenueAed: 1_100_000, ctReturn: true },
  { name: "Skyline Facility Management LLC", type: "mainland", form: "juridical_person", treatment: "standard", fye: SEP, vat: Q2, status: "active", revenueAed: 19_600_000, ctReturn: true },
  { name: "Orchid Software Solutions FZ-LLC", type: "free_zone", form: "juridical_person", treatment: "standard", fye: DEC, vat: null, status: "onboarding", revenueAed: 0 },
  { name: "Al Safa Furniture Trading LLC", type: "mainland", form: "juridical_person", treatment: "standard", fye: DEC, vat: Q1, status: "active", revenueAed: 3_300_000, ctReturn: true },
  { name: "Nomad Travel & Tours LLC", type: "mainland", form: "juridical_person", treatment: "sbr", fye: DEC, vat: Q2, status: "active", revenueAed: 2_100_000, ctReturn: true },
  { name: "Greenleaf Organic Farms LLC", type: "mainland", form: "juridical_person", treatment: "exempt", fye: DEC, vat: Q3, status: "active", revenueAed: 1_700_000 },
  { name: "Rashid Al Fahim Trading Est.", type: "individual", form: "natural_person", treatment: "standard", fye: DEC, vat: Q1, status: "active", revenueAed: 2_400_000, ctReturn: true },
];

/** Small deterministic random generator, so every seed looks the same. */
function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function slug(name: string): string {
  return name.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "").slice(0, 24);
}

const fils = (aed: number): number => Math.round(aed * 100);

export function buildDemoData(ctx: DemoContext): DemoData {
  const rand = prng(20261121);
  const { today, users } = ctx;
  const staff = users.staff;
  const ago = (n: number): IsoDate => addDays(today, -n);
  const inDays = (n: number): IsoDate => addDays(today, n);
  const ts = (d: IsoDate, hour = 9): string => `${d}T${String(hour).padStart(2, "0")}:00:00+04:00`;
  const calendar: WorkingCalendar = { holidays: ctx.holidays, weekend: UAE_WEEKEND };

  const service = (code: string): ServiceInfo => {
    const s = ctx.services.get(code);
    if (!s) throw new Error(`Service ${code} is missing from the reference data`);
    return s;
  };

  const vatRateOn = (d: IsoDate): number => {
    const r = ruleInForce(ctx.rules, "vat.rate.standard", d);
    if (!r) throw new Error(`No VAT rate in force on ${d}`);
    return intValue(r, "basis_points");
  };

  const data: DemoData = {
    clients: [],
    client_identity: [],
    client_contacts: [],
    client_documents: [],
    communications: [],
    recurrences: [],
    tasks: [],
    task_checklist: [],
    task_comments: [],
    proposals: [],
    proposal_lines: [],
    proposal_finals: [],
    invoices: [],
    payments: [],
    einvoicing_engagements: [],
    notifications: [],
    email_outbox: [],
    settings: { ...DEMO_SETTINGS },
  };

  // ---------------------------------------------------------------- clients
  const clientId = new Map<string, string>();
  const ownerOf = new Map<string, string>();
  const owners = [staff[0], staff[1], staff[2], staff[0], staff[1], staff[2], users.head];
  const parents = CLIENTS.filter((c) => !c.parent);
  const children = CLIENTS.filter((c) => c.parent);
  [...parents, ...children].forEach((c) => clientId.set(c.name, randomUUID()));

  CLIENTS.forEach((c, i) => {
    const id = clientId.get(c.name) as string;
    const owner = owners[i % owners.length] as string;
    ownerOf.set(c.name, owner);
    const n = i + 1;
    const freeZone = c.type === "free_zone" || c.type === "qfzp";
    const eid = `784-19${String(70 + (n % 25)).padStart(2, "0")}-${String(1_000_000 + n * 7919).slice(0, 7)}-${n % 10}`;
    const passport = `N${String(4_000_000 + n * 3_571)}`;
    const hasIdentity =
      c.form === "natural_person" || n % 2 === 0 || c.eidExpiresInDays !== undefined || c.passportExpiresInDays !== undefined;
    data.clients.push({
      id,
      legal_name: c.name,
      trade_name: c.name.replace(/ (LLC|FZE|FZ-LLC|FZCO|Est\.)$/, ""),
      client_type: c.type,
      legal_form: c.form,
      trade_license_no: freeZone ? `FZ-${40_000 + n}` : `DED-${700_000 + n * 13}`,
      trade_license_expiry: c.licenceExpiresInDays !== undefined ? inDays(c.licenceExpiresInDays) : inDays(60 + Math.floor(rand() * 300)),
      emirates_id_masked: hasIdentity ? maskEmiratesId(eid) : null,
      emirates_id_expiry: hasIdentity ? (c.eidExpiresInDays !== undefined ? inDays(c.eidExpiresInDays) : inDays(200 + n * 11)) : null,
      passport_masked: hasIdentity ? maskPassport(passport) : null,
      passport_expiry: hasIdentity ? (c.passportExpiresInDays !== undefined ? inDays(c.passportExpiresInDays) : inDays(400 + n * 17)) : null,
      ct_trn: c.revenueAed > 0 || c.form === "natural_person" ? `1012${String(n).padStart(11, "0")}` : null,
      vat_trn: c.vat ? `1004${String(n).padStart(11, "0")}` : null,
      financial_year_end_month: c.fye[0],
      financial_year_end_day: c.fye[1],
      tax_treatment: c.treatment,
      vat_tax_period: c.vat?.period ?? null,
      vat_period_start_month: c.vat?.start ?? null,
      address: `Office ${100 + n}, ${freeZone ? "Free Zone Business Centre" : "Business Bay Tower"}, Dubai, UAE`,
      status: c.status,
      owner_id: owner,
      parent_client_id: c.parent ? (clientId.get(c.parent) ?? null) : null,
      last_12m_revenue_fils: fils(c.revenueAed),
      last_12m_taxable_sales_fils: fils(c.taxableSalesAed ?? c.revenueAed),
      notes: c.status === "not_responding" ? "Several reminders sent; no reply yet." : null,
    });
    if (hasIdentity) {
      data.client_identity.push({ id: randomUUID(), client_id: id, emirates_id_no: eid, passport_no: passport });
    }

    const first = ["Ahmed", "Fatima", "Ravi", "Maryam", "Omar", "Leena", "Khalid", "Sophie"][n % 8] as string;
    const domain = `${slug(c.name)}.test`;
    data.client_contacts.push({
      id: randomUUID(),
      client_id: id,
      name: `${first} (demo contact)`,
      role: "Finance manager",
      email: `finance@${domain}`,
      phone: `+971 50 ${String(100_0000 + n * 3137).slice(0, 3)} ${String(1000 + n * 17).slice(0, 4)}`,
      is_primary: true,
    });
    if (n % 3 === 0) {
      data.client_contacts.push({
        id: randomUUID(),
        client_id: id,
        name: "Owner (demo contact)",
        role: "Owner",
        email: `owner@${domain}`,
        phone: null,
        is_primary: false,
      });
    }

    // documents (metadata; the seed script uploads a small placeholder file for each)
    const docs: [string, IsoDate | null][] = [["Trade License", (data.clients.at(-1)?.trade_license_expiry as IsoDate) ?? null]];
    if (hasIdentity) {
      docs.push(["Emirates ID", (data.clients.at(-1)?.emirates_id_expiry as IsoDate) ?? null]);
      docs.push(["Passport", (data.clients.at(-1)?.passport_expiry as IsoDate) ?? null]);
    }
    if (n % 2 === 1) docs.push(["MOA", null]);
    if (n % 4 === 1) docs.push(["Certificate of Incorporation", null]);
    for (const [docType, expiry] of docs) {
      data.client_documents.push({
        id: randomUUID(),
        client_id: id,
        doc_type: docType,
        file_path: `demo/${id}/${docType.toLowerCase().replace(/[^a-z]+/g, "-")}.pdf`,
        file_name: `${docType}.pdf`,
        mime_type: "application/pdf",
        size_bytes: 1024,
        expiry_date: expiry,
        uploaded_by: owner,
        received_at: ts(ago(30 + (n % 90))),
      });
    }

    // communication log: "silent" clients were last in touch weeks ago
    const lastContact = c.status === "not_responding" ? 34 : c.status === "waiting_on_client" ? 17 : n % 5;
    data.communications.push({
      id: randomUUID(),
      client_id: id,
      task_id: null,
      channel: (["email", "call", "whatsapp", "meeting"] as const)[n % 4],
      direction: "outgoing",
      summary: c.status === "not_responding" ? "Chased the missing documents again. No answer." : "Checked in about open items.",
      by_user: owner,
      at: ts(ago(lastContact), 11),
    });
  });

  // ------------------------------------------------------------- task helper
  const taskIdsByStage = new Map<string, string>();
  interface TaskSpec {
    client: string;
    code: string;
    stage: string;
    status?: "open" | "waiting_on_client" | "with_fta" | "done" | "closed";
    assignee?: string;
    reviewer?: string | null;
    periodStart?: IsoDate | null;
    periodEnd?: IsoDate | null;
    periodLabel?: string | null;
    eventDate?: IsoDate | null;
    manualDeadline?: IsoDate | null;
    startedAt: IsoDate;
    lastUpdateDaysAgo?: number;
    ftaReference?: string | null;
    ftaReplyBy?: IsoDate | null;
    recurrenceId?: string | null;
    notes?: string | null;
    filedAt?: IsoDate | null;
  }

  const addTask = (t: TaskSpec): string => {
    const s = service(t.code);
    const cid = clientId.get(t.client);
    if (!cid) throw new Error(`Unknown demo client ${t.client}`);
    if (!s.stages.includes(t.stage)) throw new Error(`${t.stage} is not a stage of ${t.code}`);
    const id = randomUUID();
    let legalDeadline: IsoDate | null = null;
    let source: "rule" | "manual" | "none" = "none";
    let ruleKey: string | null = null;
    if (t.manualDeadline) {
      legalDeadline = t.manualDeadline;
      source = "manual";
    } else if (s.ruleType !== "manual") {
      const r = computeLegalDeadline(
        { ruleType: s.ruleType, taxRuleKey: s.taxRuleKey, periodEnd: t.periodEnd ?? null, eventDate: t.eventDate ?? null },
        ctx.rules,
        { calendar },
      );
      if (r.kind === "date") {
        legalDeadline = r.date;
        source = "rule";
        ruleKey = r.ruleKey;
      }
    }
    const stageIndex = s.stages.indexOf(t.stage);
    const lastStage = stageIndex === s.stages.length - 1;
    const status = t.status ?? (lastStage ? "done" : "open");
    data.tasks.push({
      id,
      client_id: cid,
      service_id: s.id,
      period_label: t.periodLabel ?? null,
      period_start: t.periodStart ?? null,
      period_end: t.periodEnd ?? null,
      event_date: t.eventDate ?? null,
      stage: t.stage,
      status,
      assignee_id: t.assignee ?? ownerOf.get(t.client) ?? staff[0],
      reviewer_id: t.reviewer === undefined ? users.head : t.reviewer,
      legal_deadline: legalDeadline,
      legal_deadline_source: source,
      legal_deadline_rule_key: ruleKey,
      expected_end: null,
      started_at: t.startedAt,
      last_update_at: ts(ago(t.lastUpdateDaysAgo ?? Math.min(3, Math.max(0, Math.round(rand() * 5)))), 15),
      fta_reference: t.ftaReference ?? null,
      fta_query_reply_by: t.ftaReplyBy ?? null,
      recurrence_id: t.recurrenceId ?? null,
      notes: t.notes ?? null,
      filed_at: t.filedAt ? ts(t.filedAt, 14) : null,
      closed_at: status === "closed" ? ts(ago(1), 16) : null,
    });
    taskIdsByStage.set(`${t.code}|${t.stage}`, id);

    // checklist copied from the service; later stages have everything received
    const items = ctx.checklist.get(s.id) ?? [];
    const share = lastStage ? 1 : stageIndex === 0 ? 0.4 : stageIndex === 1 ? 0.8 : 1;
    items.forEach((item, idx) => {
      const received = idx < Math.round(items.length * share);
      data.task_checklist.push({
        id: randomUUID(),
        task_id: id,
        checklist_item_id: item.id,
        kind: item.kind,
        label: item.label,
        required: item.required,
        received,
        received_at: received ? ts(addDays(t.startedAt, 1 + (idx % 4)), 10) : null,
        document_id: null,
        sort_order: item.sort_order,
      });
    });
    return id;
  };

  // ------------------------------------------------ repeating CT returns
  const lastYearEnd = (fye: readonly [number, number]): IsoDate => {
    const [m, d] = fye;
    const [y] = today.split("-").map(Number) as [number];
    for (let year = y; year >= y - 2; year--) {
      const candidate = isoDate(`${year}-${String(m).padStart(2, "0")}-${String(Math.min(d, daysInMonth(year, m))).padStart(2, "0")}`);
      if (candidate < today) return candidate;
    }
    throw new Error("no year end found");
  };

  const returnStages = service("CT-1.4").stages;
  let ctCount = 0;
  for (const c of CLIENTS.filter((x) => x.ctReturn)) {
    const fyEnd = lastYearEnd(c.fye);
    const fyStart = addDays(addMonths(fyEnd, -12), 1);
    const recurrenceId = randomUUID();
    data.recurrences.push({
      id: recurrenceId,
      client_id: clientId.get(c.name),
      service_id: service("CT-1.4").id,
      frequency: "yearly",
      anchor_date: fyEnd,
      next_run: addDays(addMonths(fyEnd, 12), 1),
      active: true,
    });
    // deadline already passed (Dec year ends): most are filed, two are overdue
    const deadline = addMonths(fyEnd, 9);
    let stage: string;
    if (deadline < today) {
      stage = ctCount % 9 === 3 ? "Prepared" : ctCount % 9 === 6 ? "Data" : "Filed";
    } else {
      stage = returnStages[ctCount % 5] as string; // Data .. Client OK
    }
    const year = Number(fyEnd.slice(0, 4));
    addTask({
      client: c.name,
      code: "CT-1.4",
      stage,
      status: stage === "Filed" ? "done" : stage === "Data" ? "waiting_on_client" : "open",
      periodStart: fyStart,
      periodEnd: fyEnd,
      periodLabel: c.fye[0] === 12 ? `FY ${year}` : `FY ${year - 1}/${String(year).slice(2)}`,
      startedAt: addDays(fyEnd, 1),
      recurrenceId,
      lastUpdateDaysAgo: stage === "Data" ? 20 : undefined,
      filedAt: stage === "Filed" ? addDays(deadline, -10 - (ctCount % 20)) : null,
      notes: ctCount === 0 ? "Client prefers WhatsApp for quick questions." : null,
    });
    ctCount += 1;
  }

  // ------------------------------------------------ repeating VAT returns
  const lastVatPeriod = (v: { period: "monthly" | "quarterly"; start: number }): { start: IsoDate; end: IsoDate; label: string } => {
    const len = v.period === "monthly" ? 1 : 3;
    // walk back from this month to find the latest period end before today
    const [ty, tm] = today.split("-").map(Number) as [number, number];
    for (let back = 0; back < 15; back++) {
      const total = ty * 12 + (tm - 1) - back;
      const y = Math.floor(total / 12);
      const m = (total % 12) + 1;
      const isEnd = v.period === "monthly" || (m - (v.start + 2) + 120) % 3 === 0;
      if (!isEnd) continue;
      const end = isoDate(`${y}-${String(m).padStart(2, "0")}-${String(daysInMonth(y, m)).padStart(2, "0")}`);
      if (end >= today) continue;
      const start = addDays(addMonths(end, -len), 1);
      const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
      const sm = Number(start.slice(5, 7));
      const label = len === 1 ? `${months[m - 1]} ${y}` : `${months[sm - 1]}–${months[m - 1]} ${y}`;
      return { start, end, label };
    }
    throw new Error("no VAT period found");
  };

  let vatCount = 0;
  // "Filed this month" on the dashboard: three monthly filers filed last month's return early,
  // on a day this month before its deadline (the 28th)
  const monthStart = isoDate(`${today.slice(0, 7)}-01`);
  let filedEarly = 0;
  for (const c of CLIENTS.filter((x) => x.vat && x.status !== "inactive")) {
    const v = c.vat as { period: "monthly" | "quarterly"; start: number };
    const p = lastVatPeriod(v);
    const recurrenceId = randomUUID();
    const len = v.period === "monthly" ? 1 : 3;
    data.recurrences.push({
      id: recurrenceId,
      client_id: clientId.get(c.name),
      service_id: service("VAT-2.4").id,
      frequency: v.period,
      anchor_date: p.end,
      next_run: addDays(addMonths(p.end, len), 1),
      active: true,
    });
    const deadline = addDays(p.end, 28);
    let stage: string;
    let filedOn: IsoDate | null = null;
    if (v.period === "monthly" && filedEarly < 3) {
      stage = "Filed";
      const day = addDays(today, -(1 + filedEarly));
      const beforeDeadline = day < addDays(deadline, -3) ? day : addDays(deadline, -3);
      filedOn = beforeDeadline < monthStart ? monthStart : beforeDeadline;
      filedEarly += 1;
    } else if (deadline < today) {
      stage = vatCount % 7 === 2 ? "Reviewed" : "Filed";
    } else {
      stage = returnStages[vatCount % 5] as string;
    }
    addTask({
      client: c.name,
      code: "VAT-2.4",
      stage,
      status: stage === "Filed" ? "done" : stage === "Data" ? "waiting_on_client" : "open",
      periodStart: p.start,
      periodEnd: p.end,
      periodLabel: p.label,
      startedAt: addDays(p.end, 1),
      recurrenceId,
      filedAt: filedOn ?? (stage === "Filed" ? addDays(deadline, -3 - (vatCount % 10)) : null),
    });
    vatCount += 1;
  }

  // ------------------------------------------------ one-off work, every tracker and stage
  // Registration
  addTask({ client: "Starlight Media FZ-LLC", code: "CT-1.1", stage: "Docs", status: "waiting_on_client", eventDate: ago(50), startedAt: ago(45) });
  addTask({ client: "Golden Dune Events LLC", code: "VAT-2.1", stage: "Received", eventDate: ago(12), startedAt: ago(10), notes: "Taxable sales passed AED 375,000 this month." });
  addTask({ client: "Orchid Software Solutions FZ-LLC", code: "CT-1.1", stage: "Submitted", status: "with_fta", eventDate: ago(70), startedAt: ago(68), ftaReference: "DEMO-FTA-REG-1101" });
  addTask({
    client: "Coral Reef Diving Centre LLC",
    code: "VAT-2.1",
    stage: "FTA query",
    status: "with_fta",
    eventDate: ago(33),
    startedAt: ago(30),
    ftaReference: "DEMO-FTA-REG-1102",
    ftaReplyBy: inDays(4), // FTA query due in 4 days
  });
  addTask({ client: "Nomad Travel & Tours LLC", code: "CT-1.1", stage: "Approved", eventDate: ago(120), startedAt: ago(115), ftaReference: "DEMO-FTA-REG-1099" });
  addTask({ client: "Bright Path Recruitment LLC", code: "CT-1.1", stage: "Docs", status: "waiting_on_client", eventDate: ago(100), startedAt: ago(95), lastUpdateDaysAgo: 18 }); // overdue
  // Deregistration
  addTask({ client: "Greenleaf Organic Farms LLC", code: "CT-1.2", stage: "Docs", eventDate: ago(20), startedAt: ago(18) });
  addTask({ client: "Greenleaf Organic Farms LLC", code: "VAT-2.2", stage: "Final return", eventDate: ago(10), startedAt: ago(9) });
  addTask({ client: "Velvet Dates Company LLC", code: "CT-1.2", stage: "Submitted", status: "with_fta", eventDate: ago(60), startedAt: ago(55), ftaReference: "DEMO-FTA-DRG-2201" });
  addTask({
    client: "Sandstone Printing Press LLC",
    code: "CT-1.2",
    stage: "With FTA",
    status: "with_fta",
    eventDate: ago(150),
    startedAt: ago(131), // "Day 131 of ~120"
    lastUpdateDaysAgo: 16,
    ftaReference: "DEMO-FTA-DRG-2202",
  });
  addTask({ client: "Al Safa Furniture Trading LLC", code: "VAT-2.2", stage: "Approved", eventDate: ago(90), startedAt: ago(88), reviewer: null });
  // Compliance
  addTask({ client: "Al Noor Trading LLC", code: "CT-1.3", stage: "Change noted", eventDate: ago(3), startedAt: ago(2), notes: "Business activity added on the licence." });
  addTask({ client: "Marina Foods FZE", code: "VAT-2.3", stage: "Docs received", eventDate: ago(15), startedAt: ago(14) });
  addTask({ client: "Desert Rose Interiors LLC", code: "CT-1.3", stage: "Updated on EmaraTax", eventDate: ago(27), startedAt: ago(25) });
  addTask({ client: "Palm Crest Real Estate LLC", code: "VAT-2.7", stage: "Docs received", eventDate: ago(48), startedAt: ago(40), ftaReference: "DEMO-FTA-DEC-3301", notes: "Reconsideration of an FTA penalty decision. Window closing." });
  addTask({ client: "Seabreeze Marine Services LLC", code: "VAT-2.7", stage: "FTA review", status: "with_fta", eventDate: ago(30), startedAt: ago(28), ftaReference: "DEMO-FTA-DEC-3302" });
  addTask({ client: "Falcon Peak Engineering LLC", code: "CT-1.6", stage: "Approved", manualDeadline: ago(5), startedAt: ago(40) });
  addTask({
    client: "Emirates Spice Traders LLC",
    code: "VAT-2.5",
    stage: "Docs received",
    eventDate: isoDate("2021-12-31"), // the transitional rule gives 31 Dec 2026
    startedAt: ago(12),
    notes: "Old refund claim: must be filed by 31 Dec 2026 under the transitional rule.",
  });
  // Transfer pricing benchmarking (7 days, India team)
  addTask({ client: "Northgate Holdings LLC", code: "TP-3.1", stage: "Requested", startedAt: ago(1) });
  addTask({ client: "Atlas Freight Forwarding FZCO", code: "TP-3.1", stage: "Data received", startedAt: ago(3) });
  addTask({ client: "Harbour Point Shipping LLC", code: "TP-3.1", stage: "In progress", startedAt: ago(5) }); // day 5 of 7
  addTask({ client: "Northgate Retail LLC", code: "TP-3.1", stage: "Delivered", startedAt: ago(12) });
  // E-invoicing (third-party provider)
  addTask({ client: "Oasis Medical Supplies LLC", code: "EINV-1", stage: "Client referred", startedAt: ago(6), reviewer: null });
  addTask({ client: "Blue Lagoon Hospitality LLC", code: "EINV-1", stage: "Provider engaged", startedAt: ago(25), reviewer: null });
  addTask({ client: "Gulf Horizon Logistics LLC", code: "EINV-1", stage: "Payment due", startedAt: ago(60), reviewer: null });
  addTask({ client: "Northgate Holdings LLC", code: "EINV-1", stage: "Payment received", startedAt: ago(75), reviewer: null });
  // Advisory
  addTask({ client: "Pinnacle Legal Consultants LLC", code: "CT-1.7", stage: "Question", startedAt: ago(2), reviewer: null });
  addTask({ client: "Saffron Kitchen Restaurants LLC", code: "VAT-2.9", stage: "Researching", startedAt: ago(6), reviewer: null });
  addTask({ client: "Riverside Pharmacy LLC", code: "VAT-2.6", stage: "Advice sent", status: "done", startedAt: ago(20) });
  addTask({ client: "Northgate Properties LLC", code: "TP-3.2", stage: "Closed", status: "closed", startedAt: ago(30), reviewer: null });
  // "Done but not billed" on the dashboard: finished work whose invoice is still to raise
  // (the invoices are added with the other invoices below)
  const doneNotBilled = {
    vatRegistration: addTask({ client: "Creekside Auto Parts LLC", code: "VAT-2.1", stage: "Approved", status: "done", eventDate: ago(60), startedAt: ago(55), ftaReference: "DEMO-FTA-REG-1120" }),
    ctRegistration: addTask({ client: "Skyline Facility Management LLC", code: "CT-1.1", stage: "Approved", status: "done", eventDate: ago(80), startedAt: ago(70), ftaReference: "DEMO-FTA-REG-1121" }),
    healthCheck: addTask({ client: "Aurora Textiles FZE", code: "VAT-2.6", stage: "Advice sent", status: "done", startedAt: ago(18), reviewer: null }),
  };

  // a few comments
  const someTasks = data.tasks.slice(0, 6);
  someTasks.forEach((t, i) => {
    data.task_comments.push({
      id: randomUUID(),
      task_id: t.id,
      user_id: t.assignee_id,
      body: ["Asked the client for the trial balance.", "Draft ready for review.", "Waiting for bank statements.", "Called the client, documents promised by Thursday.", "Reviewed, two small fixes needed.", "All good, ready to file."][i],
    });
  });

  // --------------------------------------------------------------- proposals
  const proposal = (spec: {
    client: string;
    term: "advance_100" | "on_submission" | "on_completion" | "split_50_50" | "retainer";
    retainer?: "monthly" | "quarterly";
    lines: [string, string, number, number][]; // code, description, qty, unit fee AED
    status: string;
    sentDaysAgo?: number;
    acceptedDaysAgo?: number;
    rejectedDaysAgo?: number;
    approved?: boolean;
    needsApproval?: boolean;
  }): string => {
    const id = randomUUID();
    const created = ago((spec.sentDaysAgo ?? 1) + 2);
    data.proposals.push({
      id,
      client_id: clientId.get(spec.client),
      status: "draft", // lines can only be added to a draft; the final status is set afterwards
      payment_term: spec.term,
      retainer_frequency: spec.retainer ?? null,
      valid_until: addDays(spec.sentDaysAgo !== undefined ? ago(spec.sentDaysAgo) : today, DEMO_SETTINGS.proposal_validity_days),
      vat_rate_bp: vatRateOn(created),
      needs_approval: spec.needsApproval ?? false,
      created_by: staff[spec.client.length % 3],
    });
    spec.lines.forEach(([code, description, qty, unitAed], i) => {
      data.proposal_lines.push({
        id: randomUUID(),
        proposal_id: id,
        service_id: service(code).id,
        description,
        quantity: qty,
        unit_fee_fils: fils(unitAed),
        line_total_fils: qty * fils(unitAed),
        sort_order: i,
      });
    });
    data.proposal_finals.push({
      id,
      status: spec.status,
      sent_at: spec.sentDaysAgo !== undefined ? ts(ago(spec.sentDaysAgo), 10) : null,
      accepted_at: spec.acceptedDaysAgo !== undefined ? ts(ago(spec.acceptedDaysAgo), 12) : null,
      rejected_at: spec.rejectedDaysAgo !== undefined ? ts(ago(spec.rejectedDaysAgo), 12) : null,
      approved_by: spec.approved ? users.head : null,
      approved_at: spec.approved ? ts(ago((spec.sentDaysAgo ?? 0) + 1), 9) : null,
    });
    return id;
  };

  const ctAndVat: [string, string, number, number][] = [
    ["CT-1.4", "Corporate Tax return preparation & filing", 1, 5_000],
    ["VAT-2.4", "Quarterly VAT returns", 4, 1_500],
  ];
  proposal({ client: "Al Waha Consulting FZE", term: "on_submission", lines: ctAndVat, status: "draft" });
  proposal({ client: "Mirage Beauty Lounge LLC", term: "advance_100", lines: [["VAT-2.1", "VAT registration", 1, 750]], status: "pending_approval", needsApproval: true });
  proposal({ client: "Crescent Moon Jewellery LLC", term: "retainer", retainer: "monthly", lines: [["VAT-2.4", "Monthly VAT returns (retainer)", 12, 1_200]], status: "sent", sentDaysAgo: 3 });
  proposal({ client: "Zenith Fitness Clubs LLC", term: "split_50_50", lines: ctAndVat, status: "sent", sentDaysAgo: 15 });
  const acceptedAlNoor = proposal({ client: "Al Noor Trading LLC", term: "advance_100", lines: ctAndVat, status: "accepted", sentDaysAgo: 26, acceptedDaysAgo: 20 });
  const acceptedMarina = proposal({ client: "Marina Foods FZE", term: "on_submission", lines: [["VAT-2.3", "VAT registration amendment (EmaraTax)", 1, 2_000]], status: "accepted", sentDaysAgo: 20, acceptedDaysAgo: 16 });
  proposal({ client: "Cedar & Stone Contracting LLC", term: "on_completion", lines: [["TP-3.1", "Transfer pricing benchmarking study", 1, 15_000]], status: "rejected", sentDaysAgo: 30, rejectedDaysAgo: 22 });
  proposal({ client: "Lumen Education Centre LLC", term: "advance_100", lines: [["VAT-2.1", "VAT registration", 1, 3_500]], status: "expired", sentDaysAgo: 40 });

  // ---------------------------------------------------------------- invoices
  interface InvoiceSpec {
    client: string;
    description: string;
    amountAed: number;
    status: "to_raise" | "raised" | "partly_paid" | "received" | "overdue" | "no_charge";
    issuedDaysAgo?: number;
    trigger?: "acceptance" | "filed" | "closed" | "draft_sent" | "retainer" | "manual";
    raiseFromDaysAgo?: number;
    proposalId?: string;
    /** the task the invoice is for (finished work still to bill shows on the dashboard) */
    taskId?: string;
    noChargeReason?: string;
    payments?: [number, number][]; // [AED, days ago]
  }
  const invoiceSpecs: InvoiceSpec[] = [
    { client: "Rashid Al Fahim Trading Est.", description: "Corporate Tax return FY (demo)", amountAed: 4_000, status: "received", issuedDaysAgo: 75, payments: [[4_000, 60]] },
    { client: "Northgate Holdings LLC", description: "Quarterly VAT return (demo)", amountAed: 1_500, status: "overdue", issuedDaysAgo: 70, trigger: "filed" }, // 40 days past due: Head alert
    { client: "Pinnacle Legal Consultants LLC", description: "VAT returns, 2 quarters (demo)", amountAed: 3_000, status: "received", issuedDaysAgo: 50, payments: [[1_500, 40], [1_500, 25]] },
    { client: "Harbour Point Shipping LLC", description: "VAT health check (demo)", amountAed: 6_500, status: "overdue", issuedDaysAgo: 45 }, // 15 days past due
    { client: "Crescent Moon Jewellery LLC", description: "Corporate Tax return (demo)", amountAed: 5_500, status: "partly_paid", issuedDaysAgo: 20, payments: [[2_750, 8]] },
    { client: "Palm Crest Real Estate LLC", description: "VAT reconsideration (demo)", amountAed: 3_500, status: "raised", issuedDaysAgo: 10 },
    { client: "Seabreeze Marine Services LLC", description: "Corporate Tax return (demo)", amountAed: 4_500, status: "raised", issuedDaysAgo: 2 },
    { client: "Al Noor Trading LLC", description: "CT return + 4 VAT returns, 100% advance", amountAed: 11_000, status: "to_raise", trigger: "acceptance", raiseFromDaysAgo: 20, proposalId: acceptedAlNoor }, // To raise for 20 days
    { client: "Silverline Technologies FZ-LLC", description: "Corporate Tax return, on submission (demo)", amountAed: 4_800, status: "to_raise", trigger: "filed", raiseFromDaysAgo: 3 },
    { client: "Marina Foods FZE", description: "VAT registration amendment", amountAed: 0, status: "no_charge", trigger: "filed", proposalId: acceptedMarina, noChargeReason: "Covered by the CSP package" },
    // done but not billed: different services and fees
    { client: "Creekside Auto Parts LLC", description: "VAT registration (demo)", amountAed: 3_500, status: "to_raise", trigger: "closed", raiseFromDaysAgo: 6, taskId: doneNotBilled.vatRegistration },
    { client: "Skyline Facility Management LLC", description: "Corporate Tax registration (demo)", amountAed: 2_000, status: "to_raise", trigger: "closed", raiseFromDaysAgo: 4, taskId: doneNotBilled.ctRegistration },
    { client: "Aurora Textiles FZE", description: "VAT health check (demo)", amountAed: 7_500, status: "to_raise", trigger: "closed", raiseFromDaysAgo: 2, taskId: doneNotBilled.healthCheck },
  ];
  // issue in date order so invoice numbers run in date order
  invoiceSpecs
    .slice()
    .sort((a, b) => (b.issuedDaysAgo ?? -1) - (a.issuedDaysAgo ?? -1))
    .forEach((spec) => {
      const id = randomUUID();
      const issued = spec.issuedDaysAgo !== undefined ? ago(spec.issuedDaysAgo) : null;
      const supply = issued ? addDays(issued, -2) : spec.raiseFromDaysAgo !== undefined ? ago(spec.raiseFromDaysAgo) : null;
      const rate = vatRateOn(supply ?? today);
      const amount = fils(spec.amountAed);
      const vat = vatHalfUp(amount, rate);
      data.invoices.push({
        id,
        proposal_id: spec.proposalId ?? null,
        task_id: spec.taskId ?? null,
        client_id: clientId.get(spec.client),
        description: spec.description,
        trigger_event: spec.trigger ?? "manual",
        raise_from: spec.raiseFromDaysAgo !== undefined ? ago(spec.raiseFromDaysAgo) : issued,
        date_of_supply: supply,
        vat_rate_bp: rate,
        amount_fils: amount,
        vat_fils: vat,
        total_fils: amount + vat,
        issued_at: issued,
        due_at: issued ? addDays(issued, DEMO_SETTINGS.invoice_payment_days) : null,
        status: spec.status,
        no_charge_reason: spec.noChargeReason ?? null,
      });
      for (const [aed, daysAgo] of spec.payments ?? []) {
        // the last payment on a fully paid invoice also covers the VAT
        const full = spec.status === "received" && spec.payments && spec.payments.at(-1)?.[1] === daysAgo;
        const paid = full ? amount + vat - (spec.payments ?? []).slice(0, -1).reduce((s, [a]) => s + fils(a), 0) : fils(aed);
        data.payments.push({
          id: randomUUID(),
          invoice_id: id,
          amount_fils: paid,
          paid_at: ago(daysAgo),
          method: "bank_transfer",
          reference: `DEMO-PAY-${data.payments.length + 1}`,
        });
      }
    });

  // ------------------------------------------------ e-invoicing engagements
  data.einvoicing_engagements.push(
    {
      id: randomUUID(),
      client_id: clientId.get("Gulf Horizon Logistics LLC"),
      provider_name: "Demo ASP Partner One",
      revenue_group: "large",
      asp_appointed_on: ago(40),
      go_live_date: isoDate("2027-01-01"),
      fee_owed_to_finapt_fils: fils(2_500),
      fee_received_on: null,
      status: "payment_due",
    },
    {
      id: randomUUID(),
      client_id: clientId.get("Northgate Holdings LLC"),
      provider_name: "Demo ASP Partner Two",
      revenue_group: "large",
      asp_appointed_on: ago(70),
      go_live_date: isoDate("2027-01-01"),
      fee_owed_to_finapt_fils: fils(3_000),
      fee_received_on: ago(5),
      status: "payment_received",
    },
  );

  // ------------------------------------------------------- updates feed
  data.notifications.push(
    { id: randomUUID(), user_id: null, kind: "system", title: "Demo data loaded", body: "40 fake clients with tasks, proposals and invoices.", link: "/dashboard" },
    { id: randomUUID(), user_id: null, kind: "new_repeating_tasks", title: `${vatCount} VAT return tasks created`, body: "For the latest VAT periods.", link: "/services/vat" },
    { id: randomUUID(), user_id: staff[0], kind: "assigned", title: "New work assigned to you", body: "CT Amendment for Al Noor Trading LLC", link: "/my-work" },
  );

  // ------------------------------------------------------------ outbox
  const alNoor = clientId.get("Al Noor Trading LLC") as string;
  data.email_outbox.push({
    id: randomUUID(),
    to: ["finance@alnoortradingllc.test"],
    subject: "Documents we need for your Corporate Tax amendment",
    html: "<p>Dear client,</p><p>This is a demo email. It was never sent.</p>",
    client_id: alNoor,
  });

  return data;
}

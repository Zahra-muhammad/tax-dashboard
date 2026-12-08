/**
 * The client page's top part, as pure functions of the data (no database here,
 * so every rule is unit-tested): the onboarding timeline, the "what are we
 * waiting for" sentence, the next legal deadline, "What changed" and the
 * activity list. lib/data/client-overview.ts loads the data.
 */
import { maskEmiratesId, maskPassport } from "../mask";
import { daysBetween, isIsoDate, type IsoDate } from "../tax-rules/dates";

// --------------------------------------------------------------- audit rows
export interface AuditEntry {
  at: string; // timestamp
  action: string; // create | update | archive | ...
  entity: string; // table name
  user_name: string | null; // null = the system
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
}

const present = (v: unknown) => v !== null && v !== undefined && v !== "";

/**
 * The first moment a client field met a condition, from the audit log (oldest
 * first): when the record was created with it, or when an update changed it to it.
 */
export function firstTimeTrue(rows: readonly AuditEntry[], fields: readonly string[], ok: (v: unknown) => boolean): string | null {
  const oldestFirst = [...rows].filter((r) => r.entity === "clients").sort((a, b) => a.at.localeCompare(b.at));
  for (const r of oldestFirst) {
    for (const f of fields) {
      if (r.action === "create" && r.after && ok(r.after[f])) return r.at;
      if (r.action === "update" && r.after && f in r.after && ok(r.after[f]) && !(r.before && ok(r.before[f]))) return r.at;
    }
  }
  return null;
}

// --------------------------------------------------------- onboarding steps
export interface OnboardingInput {
  /** earliest accepted proposal */
  proposalAcceptedAt: string | null;
  /** the REQUIRED checklist items on the client's FIRST task (null = no task yet) */
  firstWorkDocs: { required: number; received: number; lastReceivedAt: string | null } | null;
  hasTrn: boolean;
  status: string;
  audit: readonly AuditEntry[];
}

export interface OnboardingStep {
  key: "proposal" | "documents" | "registered" | "active";
  label: string;
  done: boolean;
  current: boolean;
  /** when it happened (timestamp or date), if known */
  at: string | null;
  /** a short note under the step, e.g. "3 of 5 documents" */
  note: string | null;
}

/**
 * Proposal accepted → Documents received → Registered (TRN) → Active.
 * Every step comes from real records, never typed by hand:
 *   - Proposal accepted: the client's earliest accepted proposal.
 *   - Documents received: every REQUIRED checklist item (documents and
 *     information; optional items don't count) on the client's first task is
 *     ticked as received, dated by the last one to arrive. No task yet = not reached.
 *   - Registered: the client has a CT or VAT TRN (dated from the audit log).
 *   - Active: the client's status is, or once became, Active (from the audit log).
 * A step can be done out of order (an existing client may arrive already
 * registered). The "current" step is the first one not done yet.
 */
export function onboardingSteps(i: OnboardingInput): OnboardingStep[] {
  const docs = i.firstWorkDocs;
  const docsDone = docs !== null && docs.required > 0 && docs.received >= docs.required;
  const trnAt = firstTimeTrue(i.audit, ["ct_trn", "vat_trn"], present);
  const activeAt = firstTimeTrue(i.audit, ["status"], (v) => v === "active");
  const steps: Omit<OnboardingStep, "current">[] = [
    { key: "proposal", label: "Proposal accepted", done: i.proposalAcceptedAt !== null, at: i.proposalAcceptedAt, note: i.proposalAcceptedAt ? null : "No accepted proposal yet" },
    {
      key: "documents",
      label: "Documents received",
      done: docsDone,
      at: docsDone ? (docs?.lastReceivedAt ?? null) : null,
      note: docs === null ? "No task yet" : docs.required === 0 ? "Nothing required" : docsDone ? null : `${docs.received} of ${docs.required} required items`,
    },
    { key: "registered", label: "Registered (TRN)", done: i.hasTrn, at: i.hasTrn ? trnAt : null, note: i.hasTrn ? (trnAt ? null : "Date not recorded") : "No TRN yet" },
    { key: "active", label: "Active", done: i.status === "active" || activeAt !== null, at: activeAt, note: i.status === "active" || activeAt ? (activeAt ? null : "Date not recorded") : null },
  ];
  // "no documents needed" counts as done for the timeline
  if (docs !== null && docs.required === 0) steps[1] = { ...steps[1]!, done: true };
  const current = steps.findIndex((s) => !s.done);
  return steps.map((s, idx) => ({ ...s, current: idx === current }));
}

// ----------------------------------------------------- what we're waiting for
export interface OpenWork {
  id: string;
  service: string;
  status: string; // open | waiting_on_client | with_fta
  started_at: string; // date
  last_update_at: string; // timestamp
  fta_query_reply_by: string | null;
  /** labels of required documents/information not received yet */
  missing: string[];
}

export interface WaitingLine {
  who: "client" | "fta" | "finapt";
  text: string;
  days: number;
  tone: "red" | "amber" | "blue" | "green" | "grey";
  taskId: string | null;
}

export interface WaitingSummary {
  headline: WaitingLine;
  others: WaitingLine[];
}

const dayOf = (ts: string) => ts.slice(0, 10);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** Semicolons, because document names often contain "and" or commas themselves. */
function listShort(items: string[], max = 3): string {
  if (items.length <= max) return items.join("; ");
  return `${items.slice(0, max).join("; ")}; +${items.length - max} more`;
}

/**
 * In plain words: what we are waiting for, from whom, and for how many days.
 * Most urgent first: an FTA query we must answer, then documents the client
 * hasn't sent (longest wait first), then work sitting with the FTA.
 * `notRespondingAfterDays`: after this many days a client wait turns red.
 */
export function waitingSummary(clientName: string, work: readonly OpenWork[], today: IsoDate, notRespondingAfterDays = 14): WaitingSummary {
  const lines: (WaitingLine & { rank: number })[] = [];
  const since = (d: string) => (isIsoDate(dayOf(d)) ? Math.max(0, daysBetween(dayOf(d) as IsoDate, today)) : 0);
  for (const w of work) {
    if (w.fta_query_reply_by && isIsoDate(w.fta_query_reply_by)) {
      const left = daysBetween(today, w.fta_query_reply_by);
      lines.push({
        rank: 0,
        who: "finapt",
        text: left < 0 ? `We owe the FTA a reply on ${w.service}: it was due ${plural(-left, "day", "days")} ago.` : `We must answer an FTA query on ${w.service} within ${plural(left, "day", "days")}.`,
        days: left,
        tone: left <= 7 ? "red" : "amber",
        taskId: w.id,
      });
    }
    if (w.missing.length > 0) {
      const days = since(w.started_at);
      lines.push({
        rank: 1,
        who: "client",
        text: `Waiting for ${clientName} to send ${plural(w.missing.length, "item", "items")} for ${w.service} (${listShort(w.missing)}), for ${plural(days, "day", "days")}.`,
        days,
        tone: days >= notRespondingAfterDays ? "red" : "amber",
        taskId: w.id,
      });
    } else if (w.status === "with_fta") {
      const days = since(w.last_update_at);
      lines.push({ rank: 2, who: "fta", text: `Waiting for the FTA on ${w.service}, for ${plural(days, "day", "days")}.`, days, tone: "blue", taskId: w.id });
    }
  }
  // most urgent first; within a kind, the longest wait first (soonest for FTA replies)
  lines.sort((a, b) => a.rank - b.rank || (a.rank === 0 ? a.days - b.days : b.days - a.days));
  const strip = ({ rank: _rank, ...l }: WaitingLine & { rank: number }): WaitingLine => l;
  if (lines.length === 0) {
    return {
      headline:
        work.length === 0
          ? { who: "finapt", text: `No open work for ${clientName}.`, days: 0, tone: "grey", taskId: null }
          : { who: "finapt", text: `Nothing is waiting on ${clientName} or the FTA. The open work is with FinApt.`, days: 0, tone: "green", taskId: null },
      others: [],
    };
  }
  const [first, ...rest] = lines;
  return { headline: strip(first!), others: rest.slice(0, 4).map(strip) };
}

// ------------------------------------------------------------ next deadline
export interface DeadlineWork {
  id: string;
  service: string;
  legal_deadline: string | null;
}

/** The open work with the earliest legal deadline (overdue ones count, as they come first). */
export function nextDeadline(work: readonly DeadlineWork[], today: IsoDate): { taskId: string; date: IsoDate; days: number; service: string } | null {
  const dated = work.filter((w) => w.legal_deadline && isIsoDate(w.legal_deadline)).sort((a, b) => String(a.legal_deadline).localeCompare(String(b.legal_deadline)));
  const w = dated[0];
  if (!w || !w.legal_deadline) return null;
  const date = w.legal_deadline as IsoDate;
  return { taskId: w.id, date, days: daysBetween(today, date), service: w.service };
}

// ------------------------------------------------------------- what changed
export interface FieldChange {
  field: string;
  label: string;
  before: string;
  after: string;
}

export interface ChangeEntry {
  at: string;
  who: string;
  entity: string;
  changes: FieldChange[];
}

const LABELS: Record<string, string> = {
  legal_name: "Legal name",
  trade_name: "Trade name",
  client_type: "Licence type",
  legal_form: "Person type",
  trade_license_no: "Trade licence no.",
  trade_license_expiry: "Trade licence expiry",
  emirates_id_no: "Emirates ID",
  emirates_id_masked: "Emirates ID",
  emirates_id_expiry: "Emirates ID expiry",
  passport_no: "Passport",
  passport_masked: "Passport",
  passport_expiry: "Passport expiry",
  ct_trn: "CT TRN",
  vat_trn: "VAT TRN",
  financial_year_end_month: "Financial year end (month)",
  financial_year_end_day: "Financial year end (day)",
  tax_treatment: "Tax treatment",
  vat_tax_period: "VAT period",
  vat_period_start_month: "VAT period start month",
  address: "Address",
  status: "Status",
  owner_id: "Owner",
  parent_client_id: "Group parent",
  last_12m_revenue_fils: "Revenue (12 months)",
  last_12m_taxable_sales_fils: "Taxable sales (12 months)",
  notes: "Notes",
  name: "Contact name",
  email: "Email",
  phone: "Phone",
  role: "Contact role",
  is_primary: "Main contact",
  doc_type: "Document type",
  expiry_date: "Document expiry",
  archived_at: "Archived",
};

const NOISE = new Set(["id", "client_id", "created_at", "updated_at", "created_by", "file_path", "uploaded_by"]);

/** Emirates ID and passport numbers are ALWAYS shown masked, whatever the log holds. */
function safeValue(field: string, v: unknown): string {
  if (v === null || v === undefined || v === "") return "empty";
  const s = typeof v === "string" ? v : typeof v === "number" || typeof v === "boolean" ? String(v) : JSON.stringify(v);
  if (field === "emirates_id_no" || field === "emirates_id_masked") return s.includes("*") ? s : (maskEmiratesId(s) ?? "****");
  if (field === "passport_no" || field === "passport_masked") return s.includes("*") ? s : (maskPassport(s) ?? "****");
  if (field.endsWith("_fils") && typeof v === "number") return `AED ${(v / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
  if (field === "status") return s.replace(/_/g, " ");
  if (field === "archived_at") return "archived";
  return s.length > 60 ? `${s.slice(0, 57)}…` : s;
}

/** The latest record CHANGES (updates only, newest first), as old → new per field. */
export function whatChanged(rows: readonly AuditEntry[], limit = 5): ChangeEntry[] {
  const out: ChangeEntry[] = [];
  for (const r of [...rows].sort((a, b) => b.at.localeCompare(a.at))) {
    if (r.action !== "update" || !r.after) continue;
    const changes: FieldChange[] = [];
    for (const [field, value] of Object.entries(r.after)) {
      if (NOISE.has(field)) continue;
      const old = r.before?.[field];
      if (JSON.stringify(old ?? null) === JSON.stringify(value ?? null)) continue;
      changes.push({ field, label: LABELS[field] ?? field.replace(/_/g, " "), before: safeValue(field, old), after: safeValue(field, value) });
    }
    if (changes.length === 0) continue;
    out.push({ at: r.at, who: r.user_name ?? "The system", entity: r.entity, changes });
    if (out.length >= limit) break;
  }
  return out;
}

// ---------------------------------------------------------------- activity
export type ActivityKind = "email" | "document" | "call" | "meeting" | "message" | "stage" | "payment";

export interface ActivityItem {
  at: string; // timestamp or date
  kind: ActivityKind;
  title: string;
  detail: string | null;
  href: string | null;
}

/** Newest first; a dedupe key (e.g. an email that is both a reminder and an outbox row) shows once. */
export function sortActivity(items: readonly (ActivityItem & { key?: string })[], limit = 20): ActivityItem[] {
  const seen = new Set<string>();
  const out: ActivityItem[] = [];
  for (const it of [...items].sort((a, b) => b.at.localeCompare(a.at))) {
    if (it.key) {
      if (seen.has(it.key)) continue;
      seen.add(it.key);
    }
    const { key: _key, ...item } = it;
    out.push(item);
    if (out.length >= limit) break;
  }
  return out;
}

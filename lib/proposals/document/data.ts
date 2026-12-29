/**
 * ProposalDocData: everything that changes per client in the approved CT filing proposal
 * (proposal-template/DESIGN.md, "Variable fields"). The PowerPoint and the PDF are both
 * made from this one object. Pure functions, no database.
 *
 * A field the proposal hasn't saved yet gets a ready-made value where there is a sensible
 * one (today's date, the client's licence number, …). "Send to client" saves them all, so
 * what the client received never changes (the database refuses changes after sending).
 */
import { z } from "zod";
import { formatAedAmount } from "../../money";
import { daysInMonth, isIsoDate, type IsoDate } from "../../tax-rules/dates";
import { formatBasisPoints } from "../../tax-rules/format";
import { PAYMENT_TERM_LABELS, type PaymentTerm } from "../plan";

/** The service this design is written for: CT-1.4 Corporate Tax Return Preparation & Filing. */
export const CT_FILING_SERVICE = "CT-1.4";
/** The fees page has room for this many fee lines (each adds a 0.5 in row; a 4th reaches the footer). */
export const MAX_FEE_LINES = 3;

export interface TimelineRow {
  label: string;
  /** The column the bar starts in: 0, 1 or 2. */
  start: number;
  /** How many columns the bar covers: 1 to 3 (start + span ≤ 3). */
  span: number;
}

export interface ProposalTimeline {
  /** "8 - 10": the days in the sentence "…within 8 - 10 days from when…". */
  days: string;
  /** The three column headings: "2 – 4", "4 – 8", "8 - 10". */
  columns: [string, string, string];
  rows: [TimelineRow, TimelineRow, TimelineRow];
}

export interface ProposalDocData {
  clientName: string;
  /** "FinApt/Tax/2612/0082" */
  referenceNo: string;
  /** "Dec 24, 2026" */
  letterDate: string;
  /** "December 2026" */
  coverMonth: string;
  /** "Dubai Development Authority" */
  licenceAuthority: string;
  licenceNo: string;
  /** "Software Consultancy, Customer Service, …" (the sentence adds the full stop) */
  businessActivities: string;
  /** "2026" */
  taxYear: string;
  fees: {
    /** Each fee line: "CIT Filing of ABC LLC for TY 2026", "3,000". */
    lines: { service: string; amount: string }[];
    /** "5%" */
    vatRate: string;
    vatAmount: string;
    totalAmount: string;
    /** "100% advance" */
    paymentTerms: string;
  };
  timeline: ProposalTimeline;
  signatory: { name: string; title: string };
}

/** The sample's timeline (the approved ABC LLC proposal): the ready-made value. */
export const DEFAULT_TIMELINE: ProposalTimeline = {
  days: "8 - 10",
  columns: ["2 – 4", "4 – 8", "8 - 10"],
  rows: [
    { label: "Computation Review", start: 0, span: 1 },
    { label: "Return Review on Portal", start: 1, span: 1 },
    { label: "Filing of CT Return", start: 2, span: 1 },
  ],
};

const short = (max: number) => z.string().trim().min(1).max(max);
const rowSchema = z
  .object({ label: short(60), start: z.number().int().min(0).max(2), span: z.number().int().min(1).max(3) })
  .refine((r) => r.start + r.span <= 3, "A bar can't go past the last column.");
export const timelineSchema = z.object({
  days: short(20),
  columns: z.tuple([short(20), short(20), short(20)]),
  rows: z.tuple([rowSchema, rowSchema, rowSchema]),
});

/** What the builder reads: a proposal as loaded by lib/data/proposals.ts (FullProposal fits). */
export interface ProposalDocSource {
  ref_no: string;
  payment_term: PaymentTerm;
  vat_rate_bp: number;
  vat_fils: number;
  total_fils: number;
  letter_ref: string | null;
  letter_date: string | null;
  licence_authority: string | null;
  licence_no: string | null;
  business_activities: string | null;
  tax_year: number | null;
  payment_terms_text: string | null;
  timeline: unknown;
  signatory_name: string | null;
  signatory_title: string | null;
  client: {
    legal_name: string;
    trade_license_no: string | null;
    financial_year_end_month: number | null;
    financial_year_end_day: number | null;
  };
  lines: { description: string; line_total_fils: number; service: { code: string } }[];
  /** Settings → General: who signs by default. */
  signatoryDefaults: { name: string | null; title: string | null };
}

/** The document fields as stored on the proposal (columns of the same names). */
export interface ProposalDocFields {
  letter_ref: string | null;
  letter_date: IsoDate | null;
  licence_authority: string | null;
  licence_no: string | null;
  business_activities: string | null;
  tax_year: number | null;
  payment_terms_text: string | null;
  timeline: ProposalTimeline | null;
  signatory_name: string | null;
  signatory_title: string | null;
}

export const DOC_FIELD_LABELS: Record<keyof ProposalDocFields, string> = {
  letter_ref: "Reference no",
  letter_date: "Letter date",
  licence_authority: "Licence authority",
  licence_no: "Licence number",
  business_activities: "Business activities",
  tax_year: "Tax year",
  payment_terms_text: "Payment terms",
  timeline: "Timeline",
  signatory_name: "Signatory name",
  signatory_title: "Signatory title",
};

/** Only proposals for CT return filing get this design: its wording is about nothing else. */
export function isCtFilingProposal(lines: { service: { code: string } }[]): boolean {
  return lines.length > 0 && lines.every((l) => l.service.code === CT_FILING_SERVICE);
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;

function ymd(d: IsoDate): [number, number, number] {
  const [y, m, day] = d.split("-").map(Number);
  return [y ?? 0, m ?? 1, day ?? 1];
}

/** "Dec 24, 2026" */
export function letterDateText(d: IsoDate): string {
  const [y, m, day] = ymd(d);
  return `${MONTHS[m - 1]?.slice(0, 3)} ${day}, ${y}`;
}

/** "December 2026" */
export function coverMonthText(d: IsoDate): string {
  const [y, m] = ymd(d);
  return `${MONTHS[m - 1]} ${y}`;
}

/** "FinApt/Tax/2612/0082": year and month of the letter, then the proposal's own number. */
export function defaultLetterRef(refNo: string, letterDate: IsoDate): string {
  const [y, m] = ymd(letterDate);
  const seq = /(\d+)$/.exec(refNo)?.[1] ?? "0";
  return `FinApt/Tax/${String(y % 100).padStart(2, "0")}${String(m).padStart(2, "0")}/${seq.padStart(4, "0")}`;
}

/**
 * The client's financial year that the letter date falls in, named by the year it ends in
 * (ABC LLC, 31 December year end, letter of 24 Dec 2026: 2026). No year end on file: the
 * letter's own year.
 */
export function defaultTaxYear(letterDate: IsoDate, fyeMonth: number | null, fyeDay: number | null): number {
  const [y, m, d] = ymd(letterDate);
  if (!fyeMonth || !fyeDay) return y;
  const endDay = Math.min(fyeDay, daysInMonth(y, fyeMonth));
  const afterEnd = m > fyeMonth || (m === fyeMonth && d > endDay);
  return afterEnd ? y + 1 : y;
}

/** "100% advance" is the approved wording for paying everything up front. */
export function defaultPaymentTerms(term: PaymentTerm): string {
  return term === "advance_100" ? "100% advance" : PAYMENT_TERM_LABELS[term];
}

const filled = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null);

export function parseTimeline(v: unknown): ProposalTimeline | null {
  if (v === null || v === undefined) return null;
  const r = timelineSchema.safeParse(v);
  return r.success ? (r.data as ProposalTimeline) : null;
}

/** Saved values, else the ready-made ones (null where there is none). */
export function resolveDocFields(src: ProposalDocSource, today: IsoDate): ProposalDocFields {
  const letterDate = src.letter_date && isIsoDate(src.letter_date) ? src.letter_date : today;
  return {
    letter_date: letterDate,
    letter_ref: filled(src.letter_ref) ?? defaultLetterRef(src.ref_no, letterDate),
    licence_authority: filled(src.licence_authority),
    licence_no: filled(src.licence_no) ?? filled(src.client.trade_license_no),
    business_activities: filled(src.business_activities),
    tax_year: src.tax_year ?? defaultTaxYear(letterDate, src.client.financial_year_end_month, src.client.financial_year_end_day),
    payment_terms_text: filled(src.payment_terms_text) ?? defaultPaymentTerms(src.payment_term),
    timeline: parseTimeline(src.timeline) ?? DEFAULT_TIMELINE,
    signatory_name: filled(src.signatory_name) ?? filled(src.signatoryDefaults.name),
    signatory_title: filled(src.signatory_title) ?? filled(src.signatoryDefaults.title),
  };
}

export type ProposalDocResult = { ok: true; data: ProposalDocData; fields: ProposalDocFields } | { ok: false; problems: string[] };

/** One sentence ends "…engaged in the business of <activities>.": don't print two full stops. */
const withoutFinalStop = (s: string) => s.replace(/[.\s]+$/, "");

/** Builds the document's data from a proposal, or says what is missing. */
export function proposalDocData(src: ProposalDocSource, today: IsoDate): ProposalDocResult {
  const problems: string[] = [];
  if (!isCtFilingProposal(src.lines)) {
    problems.push(`This design is for CT return filing proposals only: every line must be ${CT_FILING_SERVICE} (Corporate Tax Return Preparation & Filing).`);
  }
  if (src.lines.length > MAX_FEE_LINES) {
    problems.push(`The fees page has room for ${MAX_FEE_LINES} fee lines; this proposal has ${src.lines.length}.`);
  }
  if (src.timeline !== null && src.timeline !== undefined && !parseTimeline(src.timeline)) problems.push("The saved timeline can't be read. Save the timeline again.");
  const f = resolveDocFields(src, today);
  const missing = (Object.keys(DOC_FIELD_LABELS) as (keyof ProposalDocFields)[]).filter((k) => f[k] === null).map((k) => DOC_FIELD_LABELS[k]);
  if (missing.length) problems.push(`Fill in: ${missing.join(", ")}.`);
  if (problems.length) return { ok: false, problems };

  // every field is filled at this point (checked just above)
  const need = <T>(v: T | null): T => {
    if (v === null) throw new Error("missing document field");
    return v;
  };
  const letterDate = need(f.letter_date);
  const rate = formatBasisPoints(src.vat_rate_bp);
  return {
    ok: true,
    fields: f,
    data: {
      clientName: src.client.legal_name.trim(),
      referenceNo: need(f.letter_ref),
      letterDate: letterDateText(letterDate),
      coverMonth: coverMonthText(letterDate),
      licenceAuthority: need(f.licence_authority),
      licenceNo: need(f.licence_no),
      businessActivities: withoutFinalStop(need(f.business_activities)),
      taxYear: String(need(f.tax_year)),
      fees: {
        lines: src.lines.map((l) => ({ service: l.description.trim(), amount: formatAedAmount(l.line_total_fils) })),
        vatRate: rate,
        vatAmount: formatAedAmount(src.vat_fils),
        totalAmount: formatAedAmount(src.total_fils),
        paymentTerms: need(f.payment_terms_text),
      },
      timeline: need(f.timeline),
      signatory: { name: need(f.signatory_name), title: need(f.signatory_title) },
    },
  };
}

/** "CT Filing Proposal - ABC LLC": the downloaded file's name, without characters Windows refuses. */
export function proposalFileBase(clientName: string): string {
  const safe = clientName
    .replace(/[\\/:*?"<>|]/g, " ")
    .replace(/\p{Cc}/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/, "");
  return `CT Filing Proposal - ${safe || "Client"}`;
}

/** Content-Disposition for a download whose name may hold non-English letters (RFC 6266). */
export function attachmentHeader(fileName: string): string {
  const ascii = fileName.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

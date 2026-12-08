/**
 * Staff stay in control, with a reason for every change from what the calculator suggested.
 *
 * `staffEdits` lists the changes in a calculation, each with the reason staff gave (stored in
 * the calculator's own workspace):
 * - a trial balance line moved to another tax category (reason: the line's note);
 * - an input VAT treatment changed (reason: the VAT line's reason);
 * - a repeated invoice line counted after all (reason: the VAT line's reason);
 * - a figure typed by hand instead of read from the file (reason: the figure's note);
 * - a line accepted from the general ledger (reason: the ledger evidence, filled in by itself).
 *
 * A save is refused while any of these has no reason (`missingReasons`), and the database
 * refuses a changed line without one too. `calculationLines` turns the calculation into the
 * rows of `calculation_lines` (one per trial balance line, sub-line and invoice line), so every
 * version keeps what was suggested, what was used, and why. Pure functions.
 */
import { classifyLines } from "@/lib/calculator/engine/classify";
import type { Category, Headline, Sourced, Workspace } from "@/lib/calculator/engine/types";
import { CATEGORY_MAP } from "@/lib/calculator/engine/types";
import type { Evaluation } from "@/lib/calculator/engine/workspace";

export type EditKind = "category" | "vat_treatment" | "count_repeat" | "by_hand" | "ledger_line";

export interface StaffEdit {
  /** The line or figure: a trial balance key, an invoice key, or "headline:pbt". */
  key: string;
  kind: EditKind;
  /** Plain words for the screen, e.g. "Consultancy fees: Normal expense → Entertainment (client)". */
  what: string;
  reason: string;
  /** Where staff type the reason: "accounts", "vat" or "numbers". */
  section: "accounts" | "vat" | "numbers";
}

const HEADLINE_LABEL: Record<string, string> = {
  pbt: "Profit before tax",
  revenue: "Revenue",
  totalIncome: "Total income",
  sharedOverheads: "Shared overheads",
  otherDeductions: "Other deductions",
};

const catLabel = (c: Category) => CATEGORY_MAP[c]?.label ?? c;

/** The category each trial balance line gets without anyone's choice. */
export function automaticCategories(ws: Workspace): Map<string, Category> {
  return new Map(classifyLines(ws.tbLines, { mappings: {}, relatedParties: ws.relatedParties }).map((l) => [l.key, l.category]));
}

export function staffEdits(ws: Workspace, ev: Evaluation): StaffEdit[] {
  const edits: StaffEdit[] = [];
  const auto = automaticCategories(ws);

  for (const line of ev.classified) {
    const suggested = auto.get(line.key);
    if (ws.mappings[line.key] && suggested && suggested !== line.category) {
      edits.push({
        key: line.key,
        kind: "category",
        what: `${line.account}: ${catLabel(suggested)} → ${catLabel(line.category)}`,
        reason: ws.answers[line.key]?.note?.trim() ?? "",
        section: "accounts",
      });
    }
  }

  for (const sub of ev.subLines) {
    if (sub.source !== "gl") continue;
    edits.push({ key: sub.key, kind: "ledger_line", what: `${sub.label} (from the general ledger)`, reason: ledgerReason(sub.evidence), section: "accounts" });
  }

  for (const l of [...ev.vat.purchases, ...ev.vat.imports]) {
    const reason = ws.vatChoices?.[l.key]?.reason?.trim() ?? "";
    if (l.chosen && !l.excluded) edits.push({ key: l.key, kind: "vat_treatment", what: `Input VAT on ${l.number || l.key}: ${l.auto} → ${l.treatment}`, reason, section: "vat" });
    else if (l.dupOf && !l.excluded) edits.push({ key: l.key, kind: "count_repeat", what: `${l.number || l.key} counted although it repeats ${l.dupOf}`, reason, section: "vat" });
  }
  for (const l of ev.vat.sales) {
    if (l.dupOf && !l.excluded) {
      edits.push({ key: l.key, kind: "count_repeat", what: `${l.number || l.key} counted although it repeats ${l.dupOf}`, reason: ws.vatChoices?.[l.key]?.reason?.trim() ?? "", section: "vat" });
    }
  }

  for (const [k, label] of Object.entries(HEADLINE_LABEL)) {
    const s = ws.headline[k as keyof Headline] as Sourced | undefined;
    if (s?.byHand && s.value !== undefined) {
      edits.push({ key: `headline:${k}`, kind: "by_hand", what: `${label} typed by hand`, reason: s.note?.trim() ?? "", section: "numbers" });
    }
  }
  return edits;
}

/** The edits that still need a reason. A save is refused while this is not empty. */
export function missingReasons(edits: readonly StaffEdit[]): StaffEdit[] {
  return edits.filter((e) => e.reason.length === 0);
}

function ledgerReason(evidence: readonly string[]): string {
  const shown = evidence.slice(0, 3).join("; ");
  return `Accepted from the general ledger${shown ? `: ${shown}` : ""}`.slice(0, 1000);
}

export interface CalculationLineRow {
  account: string | null;
  label: string;
  amount_fils: number;
  suggested_treatment: string;
  final_treatment: string;
  source: "auto" | "manual";
  edit_reason: string | null;
  excluded: boolean;
  details: Record<string, unknown>;
  sort_order: number;
}

const fils = (aed: number) => Math.round(aed * 100);
const REPEAT = "left_out_repeat";

/** The rows of calculation_lines for one saved version. */
export function calculationLines(ws: Workspace, ev: Evaluation): CalculationLineRow[] {
  const rows: CalculationLineRow[] = [];
  const auto = automaticCategories(ws);
  let n = 0;

  for (const line of ev.classified) {
    const suggested = auto.get(line.key) ?? line.category;
    const changed = suggested !== line.category;
    rows.push({
      account: line.account || null,
      label: line.account || `Row ${line.row}`,
      amount_fils: fils(line.balance),
      suggested_treatment: suggested,
      final_treatment: line.category,
      source: "auto",
      edit_reason: changed ? (ws.answers[line.key]?.note?.trim() || null) : null,
      excluded: false,
      details: { part: "tb", key: line.key, row: line.row, sheet: line.sheet, file: line.file ?? null, evidence: line.evidence, answer: ws.answers[line.key] ?? null },
      sort_order: n++,
    });
  }

  for (const sub of ev.subLines) {
    const manual = sub.source === "gl";
    rows.push({
      account: null,
      label: sub.label || "Sub-line",
      amount_fils: fils(sub.amount),
      suggested_treatment: sub.category,
      final_treatment: sub.category,
      source: manual ? "manual" : "auto",
      edit_reason: manual ? ledgerReason(sub.evidence) : null,
      excluded: false,
      details: { part: "sub", key: sub.key, parentKey: sub.parentKey, from: sub.source, answer: ws.answers[sub.key] ?? null },
      sort_order: n++,
    });
  }

  for (const l of ev.vat.sales) {
    const suggested = l.dupOf ? REPEAT : l.supply;
    const used = l.excluded ? REPEAT : l.supply;
    rows.push({
      account: l.number || null,
      label: l.party || l.number || `Row ${l.row}`,
      amount_fils: fils(l.net),
      suggested_treatment: suggested,
      final_treatment: used,
      source: "auto",
      edit_reason: suggested !== used ? (ws.vatChoices?.[l.key]?.reason?.trim() || null) : null,
      excluded: false,
      details: { part: "sales", key: l.key, date: l.date ?? null, trn: l.trn ?? null, vat_fils: fils(l.vat), box: l.box ?? null, dupOf: l.dupOf ?? null },
      sort_order: n++,
    });
  }

  for (const [part, lines] of [["purchases", ev.vat.purchases], ["imports", ev.vat.imports]] as const) {
    for (const l of lines) {
      const suggested = l.dupOf ? REPEAT : l.auto;
      const used = l.excluded ? REPEAT : l.treatment;
      rows.push({
        account: l.number || null,
        label: l.party || l.number || `Row ${l.row}`,
        amount_fils: fils(l.net),
        suggested_treatment: suggested,
        final_treatment: used,
        source: "auto",
        edit_reason: suggested !== used ? (l.reason?.trim() || null) : null,
        excluded: false,
        details: { part, key: l.key, date: l.date ?? null, trn: l.trn ?? null, vat_fils: fils(l.vat), counted_fils: fils(l.counted), dupOf: l.dupOf ?? null },
        sort_order: n++,
      });
    }
  }
  return rows;
}

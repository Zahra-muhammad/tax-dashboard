/**
 * What a calculation comes to, for `calculations.result_json`, the task page and the review
 * buttons. Worked out again on the server from the saved workspace (never taken from the
 * browser). Pure functions.
 */
import { openQuestions } from "@/lib/calculator/engine/classify";
import type { Workspace } from "@/lib/calculator/engine/types";
import type { Evaluation } from "@/lib/calculator/engine/workspace";
import { flagsFor, type CalcKind } from "./kinds";
import type { CalculatorSettings } from "./rules";

export interface OpenItems {
  /** Profile answers still needed (only once there is corporate tax data). */
  profile: number;
  /** Trial balance lines with an unanswered question. */
  lines: number;
  /** HIGH and MEDIUM flags not resolved with a note. */
  flags: number;
}

export interface CalculationResult {
  /** True when there is a trial balance or a profit figure. */
  hasCt: boolean;
  ct: { taxAed: number; taxableAed: number; pbtAed: number; regime: string; effectiveRate: number } | null;
  vat: { payableAed: number; outputAed: number; inputAed: number; blockedAed: number; heldAed: number; boxes: { id: string; label: string; amount: number | null; vat: number | null }[] } | null;
  open: OpenItems;
  /** No open questions and no open HIGH or MEDIUM flags: the figure can be approved and filed. */
  final: boolean;
  flags: { high: number; medium: number; resolved: number };
  /** Which tax rule versions the figures used, and which had none (the engine's built-in value). */
  settings: { periodEnd: string; lateFrom: string; rules: { setting: string; ruleKey: string; ruleId: string | null; status: string; value: number | string }[] };
}

/**
 * What still needs a person before the figure is final. The VAT calculator asks no profile
 * or account-line questions (those are corporate tax), and each calculator counts only its
 * own checks (lib/calculator/kinds.ts).
 */
export function openItems(ws: Workspace, ev: Evaluation, kind: CalcKind = "ct"): OpenItems {
  const flags = flagsFor(kind, ev.flags).filter((f) => (f.level === "HIGH" || f.level === "MEDIUM") && !ws.resolved[f.key]).length;
  if (kind === "vat") return { profile: 0, lines: 0, flags };
  const ctData = ws.tbLines.length > 0 || ws.headline.pbt.value !== undefined;
  const open = (category: Parameters<typeof openQuestions>[0], key: string, account: string, evidence?: string, rp?: string) => openQuestions(category, ws.answers[key], evidence, rp, account).length > 0;
  const lines = ev.classified.filter((l) => open(l.category, l.key, l.account, l.evidence, l.relatedParty) || ev.subLines.some((s) => s.parentKey === l.key && open(s.category, s.key, s.label))).length;
  return { profile: ctData ? ev.fieldSummary.need : 0, lines, flags };
}

export function calculationResult(ws: Workspace, ev: Evaluation, settings: CalculatorSettings, kind: CalcKind = "ct"): CalculationResult {
  const hasCt = ws.tbLines.length > 0 || ws.headline.pbt.value !== undefined;
  const open = openItems(ws, ev, kind);
  const shown = flagsFor(kind, ev.flags);
  const r = ev.result;
  const v = ev.vat;
  return {
    hasCt,
    ct: hasCt ? { taxAed: Math.round(r.tax), taxableAed: Math.round(r.taxableAfterLoss), pbtAed: r.pbt, regime: r.regime, effectiveRate: r.effectiveRate } : null,
    vat: v.hasData
      ? {
          payableAed: v.payable,
          outputAed: v.outputVat,
          inputAed: v.inputRecoverable,
          blockedAed: v.inputBlocked,
          heldAed: v.inputHeld,
          boxes: v.boxes.map((b) => ({ id: b.id, label: b.label, amount: b.amount ?? null, vat: b.vat ?? null })),
        }
      : null,
    open,
    final: open.profile + open.lines + open.flags === 0,
    flags: {
      high: shown.filter((f) => f.level === "HIGH").length,
      medium: shown.filter((f) => f.level === "MEDIUM").length,
      resolved: shown.filter((f) => ws.resolved[f.key]).length,
    },
    settings: {
      periodEnd: settings.periodEnd,
      lateFrom: settings.lateFrom,
      rules: settings.uses.map((u) => ({ setting: u.setting, ruleKey: u.ruleKey, ruleId: u.rule?.id ?? null, status: u.status, value: u.value })),
    },
  };
}

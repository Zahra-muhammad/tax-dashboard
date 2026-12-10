/**
 * Works a saved calculation out again from its workspace, with the tax rules in force for
 * its period. The server uses this for every save, review and approval, so the stored result
 * always matches the workspace (the browser's own figures are never trusted). Synchronous:
 * the engine settings are applied and put back around it.
 */
import type { Workspace } from "@/lib/calculator/engine/types";
import { evaluate, type Evaluation } from "@/lib/calculator/engine/workspace";
import { isIsoDate, type IsoDate } from "@/lib/tax-rules/dates";
import type { TaxRule } from "@/lib/tax-rules/rules";
import { withCalculatorSettings } from "./apply";
import { calculationLines, missingReasons, staffEdits, type CalculationLineRow, type StaffEdit } from "./edits";
import type { CalcKind } from "./kinds";
import { calculationResult, type CalculationResult } from "./result";
import { calculatorSettings, type CalculatorSettings } from "./rules";

export interface Recomputed {
  settings: CalculatorSettings;
  evaluation: Evaluation;
  result: CalculationResult;
  lines: CalculationLineRow[];
  edits: StaffEdit[];
  missing: StaffEdit[];
}

/** The period end that picks the rule versions: the workspace's, else the task's, else today. */
export function periodEndFor(ws: Workspace, taskPeriodEnd: string | null, today: IsoDate): IsoDate {
  const own = ws.profile.periodEnd;
  if (own && isIsoDate(own)) return own;
  if (taskPeriodEnd && isIsoDate(taskPeriodEnd)) return taskPeriodEnd;
  return today;
}

export function recompute(ws: Workspace, rules: readonly TaxRule[], periodEnd: IsoDate, kind: CalcKind = "ct"): Recomputed {
  const settings = calculatorSettings(rules, periodEnd);
  return withCalculatorSettings(settings, () => {
    const evaluation = evaluate(ws);
    const edits = staffEdits(ws, evaluation);
    return {
      settings,
      evaluation,
      result: calculationResult(ws, evaluation, settings, kind),
      lines: calculationLines(ws, evaluation),
      edits,
      missing: missingReasons(edits),
    };
  });
}

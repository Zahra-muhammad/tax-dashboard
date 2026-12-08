/**
 * Working papers for a saved calculation: the calculator's own Excel and PDF exports, made
 * with the tax rules in force for the period. The Excel "Settings used" sheet is rewritten to
 * show the tax_rules version behind each figure (its legal reference, dates and whether the
 * tax team still has to check it). File names keep the calculator's CT-… / VAT-… pattern, so
 * the calculator refuses its own exports if someone uploads one again.
 */
import * as XLSX from "xlsx";
import { exportFileName, workingPaper } from "@/lib/calculator/engine/export";
import { clientReport } from "@/lib/calculator/engine/pdf";
import { SETTING_INFO, formatSetting } from "@/lib/calculator/engine/settings";
import type { Workspace } from "@/lib/calculator/engine/types";
import { evaluate } from "@/lib/calculator/engine/workspace";
import type { IsoDate } from "@/lib/tax-rules/dates";
import { REFERENCE_STATUS_LABEL, type TaxRule } from "@/lib/tax-rules/rules";
import { withCalculatorSettings } from "./apply";
import { calculatorSettings, type SettingUse } from "./rules";

function statusText(u: SettingUse): string {
  if (u.status === "missing") return "No tax rule in force on this date: the calculator's built-in value";
  if (u.status === "replaced") return "Not used: the fixed late-filing rule in force applies";
  if (!u.rule) return "";
  if (u.rule.confirmed) return "Confirmed by the tax team";
  return REFERENCE_STATUS_LABEL[u.rule.referenceStatus] ?? "Not yet confirmed by the tax team";
}

function settingsSheet(uses: SettingUse[]): XLSX.WorkSheet {
  const rows: (string | number)[][] = [["Setting", "What it is", "Value used", "Tax rule", "Legal reference", "In force from", "In force to", "Status"]];
  for (const u of uses) {
    const info = SETTING_INFO.find((s) => s.key === u.setting);
    rows.push([
      u.setting,
      info?.label ?? "",
      info ? formatSetting(info) : String(u.value),
      u.ruleKey,
      u.rule?.legalReference || (u.rule ? "Source missing" : ""),
      u.rule?.effectiveFrom ?? "",
      u.rule?.effectiveTo ?? "",
      statusText(u),
    ]);
  }
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws["!cols"] = [34, 46, 18, 44, 60, 14, 14, 44].map((wch) => ({ wch }));
  return ws;
}

export function workingPaperFile(ws: Workspace, rules: readonly TaxRule[], periodEnd: IsoDate): { bytes: Uint8Array; fileName: string } {
  const settings = calculatorSettings(rules, periodEnd);
  return withCalculatorSettings(settings, () => {
    const ev = evaluate(ws);
    const wb = XLSX.read(workingPaper(ws, ev), { type: "array" });
    wb.Sheets["Settings used"] = settingsSheet(settings.uses);
    if (!wb.SheetNames.includes("Settings used")) wb.SheetNames.push("Settings used");
    return { bytes: new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer), fileName: exportFileName(ws, "xlsx") };
  });
}

export function clientReportFile(ws: Workspace, rules: readonly TaxRule[], periodEnd: IsoDate): { bytes: Uint8Array; fileName: string } {
  const settings = calculatorSettings(rules, periodEnd);
  return withCalculatorSettings(settings, () => {
    const ev = evaluate(ws);
    return { bytes: clientReport(ws, ev), fileName: exportFileName(ws, "pdf") };
  });
}

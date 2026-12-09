/**
 * A client's CT and VAT calculations, for the client profile's "Calculations" tab
 * (user, 9 Dec 2026: "whatever the VAT or CT calculator is used for, put the calculation
 * in their profile"). Pure: the page loads the rows, this groups them by return.
 */
import { z } from "zod";

export type CalcStatus = "draft" | "in_review" | "approved" | "superseded";

export const CALC_STATUS_LABEL: Record<CalcStatus, string> = {
  draft: "Draft",
  in_review: "With the reviewer",
  approved: "Approved",
  superseded: "Replaced by a later version",
};

export interface CalcVersion {
  id: string;
  version: number;
  status: CalcStatus;
  savedAt: string;
  preparedBy: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewComment: string | null;
  figures: CalcFigure[];
  documentIds: string[];
}

export interface CalcRow extends CalcVersion {
  taskId: string | null;
  type: "ct" | "vat";
  task: { period: string | null; filed: boolean; service: string; tax: "CT" | "VAT" } | null;
}

export interface CalcGroup {
  taskId: string | null;
  type: "ct" | "vat";
  /** "Corporate Tax return · FY 2025" */
  title: string;
  filed: boolean;
  latest: CalcVersion;
  /** older versions, newest first */
  earlier: CalcVersion[];
}

export interface CalcFigure {
  label: string;
  /** whole fils, never negative (a refund says so in its label) */
  fils: number;
}

const resultSchema = z
  .object({
    ct: z.object({ taxAed: z.number() }).nullable().optional(),
    vat: z.object({ payableAed: z.number() }).nullable().optional(),
  })
  .loose();

/** What a saved result comes to: corporate tax payable, VAT payable or refundable. */
export function calcFigures(result: unknown): CalcFigure[] {
  const r = resultSchema.safeParse(result);
  if (!r.success) return [];
  const out: CalcFigure[] = [];
  if (r.data.ct) out.push({ label: "Corporate tax payable", fils: Math.round(r.data.ct.taxAed * 100) });
  if (r.data.vat) out.push({ label: r.data.vat.payableAed >= 0 ? "VAT payable" : "VAT refundable", fils: Math.round(Math.abs(r.data.vat.payableAed) * 100) });
  return out;
}

/** One group per return (task), newest work first; each with its latest version on top. */
export function groupCalculations(rows: CalcRow[]): CalcGroup[] {
  const byTask = new Map<string, CalcRow[]>();
  for (const r of rows) {
    const key = `${r.taskId ?? "none"}:${r.type}`;
    byTask.set(key, [...(byTask.get(key) ?? []), r]);
  }
  const groups: CalcGroup[] = [];
  for (const list of byTask.values()) {
    const sorted = [...list].sort((a, b) => b.version - a.version);
    const [latest, ...earlier] = sorted;
    if (!latest) continue;
    const what = latest.task?.service ?? (latest.type === "vat" ? "VAT return" : "Corporate Tax return");
    groups.push({
      taskId: latest.taskId,
      type: latest.type,
      title: latest.task?.period ? `${what} · ${latest.task.period}` : what,
      filed: latest.task?.filed ?? false,
      latest: strip(latest),
      earlier: earlier.map(strip),
    });
  }
  return groups.sort((a, b) => b.latest.savedAt.localeCompare(a.latest.savedAt));
}

function strip(r: CalcRow): CalcVersion {
  return {
    id: r.id,
    version: r.version,
    status: r.status,
    savedAt: r.savedAt,
    preparedBy: r.preparedBy,
    reviewedBy: r.reviewedBy,
    reviewedAt: r.reviewedAt,
    reviewComment: r.reviewComment,
    figures: r.figures,
    documentIds: r.documentIds,
  };
}

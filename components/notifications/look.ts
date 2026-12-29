import { dubaiDateOf, fmtDateTime } from "@/lib/format";
import { addDays, isoDate, type IsoDate } from "@/lib/tax-rules/dates";

/** The little round icon in front of an update: what kind of news it is, at a glance. */
export function feedIcon(kind: string): { glyph: string; className: string } {
  if (kind === "approval_needed" || kind === "sent_back") return { glyph: kind === "sent_back" ? "↩" : "?", className: "bg-amber-bg text-amber-fg" };
  if (/approv|accepted|filed|paid|payment_received|import_finished/.test(kind)) return { glyph: "✓", className: "bg-green-bg text-green-fg" };
  if (/repeating|recurr|created|renewal/.test(kind)) return { glyph: "↻", className: "bg-blue-bg text-blue-fg" };
  if (/document/.test(kind)) return { glyph: "↓", className: "bg-amber-bg text-amber-fg" };
  if (kind === "task_due_soon" || kind === "deadline_soon") return { glyph: "!", className: "bg-amber-bg text-amber-fg" };
  if (/overdue|not_responding|expired|rejected|deadline|past_expected/.test(kind)) return { glyph: "!", className: "bg-red-bg text-red-fg" };
  if (/^rule_/.test(kind)) return { glyph: "§", className: "bg-yellow-bg text-yellow-fg" };
  if (/assigned/.test(kind)) return { glyph: "@", className: "bg-azure-soft text-azure-strong" };
  return { glyph: "→", className: "bg-soft text-ink-2" };
}

/** "Today", "Yesterday" or "8 Dec 2026" (Dubai days). */
export function dayName(timestamp: string, today: IsoDate): string {
  const day = dubaiDateOf(timestamp);
  if (day === today) return "Today";
  if (day === addDays(isoDate(today), -1)) return "Yesterday";
  return fmtDateTime(timestamp).split(",")[0] ?? "";
}

/** "Today, 14:05" */
export function whenLabel(timestamp: string, today: IsoDate): string {
  return `${dayName(timestamp, today)}, ${fmtDateTime(timestamp).split(", ")[1] ?? ""}`;
}

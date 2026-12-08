import { isIsoDate } from "@/lib/tax-rules/dates";

/** One per line: "2026-12-02 National Day". */
export function parseHolidayLines(textBlock: string): { date: string; name: string }[] | { error: string } {
  const out: { date: string; name: string }[] = [];
  for (const [i, raw] of textBlock.split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (!line) continue;
    const m = /^(\d{4}-\d{2}-\d{2})\s*[,;\t ]\s*(.+)$/.exec(line);
    if (!m || !isIsoDate(m[1] ?? "")) return { error: `Line ${i + 1}: use "YYYY-MM-DD Name".` };
    out.push({ date: m[1] as string, name: (m[2] as string).slice(0, 120) });
  }
  return out;
}


/**
 * The search box ("search everything", user, 9 Dec 2026): reading what someone typed.
 * Pure, so it is tested without a database. The database part is lib/search/everything.ts.
 */
import { addDays, isIsoDate, type IsoDate } from "@/lib/tax-rules/dates";

/** Shortest query worth sending to the database. */
export const MIN_QUERY = 2;

/**
 * The text as a database "contains" pattern (`%text%`). Characters that mean
 * something in a PostgREST filter (`,` `(` `)`) or in a LIKE pattern (`%` `_` `\`)
 * become spaces, so they can't change the filter. Null when too short.
 */
export function likePattern(q: string): string | null {
  const clean = q.replace(/[%_,()\\*"]/g, " ").replace(/\s+/g, " ").trim();
  return clean.length >= MIN_QUERY ? `%${clean}%` : null;
}

const MONTH_NAMES = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** "dec", "december", "sept" → 1–12; anything else → null. */
function monthOf(word: string): number | null {
  const w = word.toLowerCase().replace(/\.$/, "");
  if (w.length < 3) return null;
  const i = MONTH_NAMES.findIndex((m) => m.startsWith(w) || (w === "sept" && m === "september"));
  return i === -1 ? null : i + 1;
}

function iso(y: number, m: number, d: number): IsoDate | null {
  const s = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  if (!isIsoDate(s)) return null;
  // isIsoDate checks the shape; a real day of that month too (no 30 Feb)
  const back = new Date(`${s}T00:00:00Z`);
  return back.getUTCMonth() + 1 === m && back.getUTCDate() === d ? (s as IsoDate) : null;
}

export type DateQuery = { kind: "day"; date: IsoDate } | { kind: "month"; month: string /* YYYY-MM */ };

/**
 * A date in what was typed, read the UAE way (day before month):
 * "16 Dec", "16th December 2026", "Dec 16", "16/12", "16/12/2026", "16-12-2026",
 * "2026-12-16", "today", "tomorrow", "yesterday"; a month: "Dec", "December 2026",
 * "12/2026". With no year, the current one. Null when it isn't a date.
 */
export function parseDateQuery(q: string, today: IsoDate): DateQuery | null {
  const t = q.trim().toLowerCase().replace(/,/g, " ").replace(/\s+/g, " ");
  if (!t) return null;
  const year = Number(today.slice(0, 4));
  if (t === "today") return { kind: "day", date: today };
  if (t === "tomorrow") return { kind: "day", date: addDays(today, 1) };
  if (t === "yesterday") return { kind: "day", date: addDays(today, -1) };

  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  if (m) {
    const d = iso(Number(m[1]), Number(m[2]), Number(m[3]));
    return d ? { kind: "day", date: d } : null;
  }
  // 16/12/2026, 16-12-26, 16.12, 16/12
  m = /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2}|\d{4}))?$/.exec(t);
  if (m) {
    const y = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : year;
    const d = iso(y, Number(m[2]), Number(m[1]));
    return d ? { kind: "day", date: d } : null;
  }
  // 12/2026 → a month
  m = /^(\d{1,2})[/.-](\d{4})$/.exec(t);
  if (m) {
    const mo = Number(m[1]);
    return mo >= 1 && mo <= 12 ? { kind: "month", month: `${m[2]}-${String(mo).padStart(2, "0")}` } : null;
  }
  // 16 dec [2026], 16th december [2026]
  m = /^(\d{1,2})(?:st|nd|rd|th)? ([a-z]+\.?)(?: (\d{4}))?$/.exec(t);
  if (m) {
    const mo = monthOf(m[2] ?? "");
    const d = mo ? iso(m[3] ? Number(m[3]) : year, mo, Number(m[1])) : null;
    return d ? { kind: "day", date: d } : null;
  }
  // dec 16 [2026]
  m = /^([a-z]+\.?) (\d{1,2})(?:st|nd|rd|th)?(?: (\d{4}))?$/.exec(t);
  if (m) {
    const mo = monthOf(m[1] ?? "");
    const d = mo ? iso(m[3] ? Number(m[3]) : year, mo, Number(m[2])) : null;
    return d ? { kind: "day", date: d } : null;
  }
  // dec, december, december 2026
  m = /^([a-z]+\.?)(?: (\d{4}))?$/.exec(t);
  if (m) {
    const mo = monthOf(m[1] ?? "");
    return mo ? { kind: "month", month: `${m[2] ?? year}-${String(mo).padStart(2, "0")}` } : null;
  }
  return null;
}

/** services.tax → the address of that tax's page (/services/…). */
export const TAX_PAGE: Record<string, string> = {
  CT: "ct",
  VAT: "vat",
  TP: "tp",
  EINV: "einvoicing",
  P2: "pillar-two",
};

export type HitKind = "page" | "date" | "client" | "contact" | "task" | "service" | "proposal" | "invoice" | "document" | "rule" | "person";

export interface SearchHit {
  kind: HitKind;
  /** unique within the results */
  key: string;
  title: string;
  sub?: string;
  href: string;
}

export interface SearchGroup {
  label: string;
  hits: SearchHit[];
}

/** A page of the app the search can open by its name (and a few other words for it). */
export interface PageEntry {
  label: string;
  href: string;
  words?: string;
}

/** Pages whose name (or other words) contain what was typed, best first. */
export function matchPages(pages: PageEntry[], q: string): SearchHit[] {
  const t = q.trim().toLowerCase();
  if (!t) return [];
  return pages
    .map((p) => {
      const label = p.label.toLowerCase();
      const score = label.startsWith(t) ? 0 : label.includes(t) ? 1 : (p.words ?? "").toLowerCase().includes(t) ? 2 : -1;
      return { p, score };
    })
    .filter((x) => x.score >= 0)
    .sort((a, b) => a.score - b.score)
    .slice(0, 6)
    .map(({ p }) => ({ kind: "page" as const, key: `page:${p.href}`, title: p.label, href: p.href }));
}

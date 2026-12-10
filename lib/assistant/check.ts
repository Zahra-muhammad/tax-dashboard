/**
 * Checks and tidies what Claude wrote, before anyone sees it. Pure.
 *   - every amount, percentage, date and number of days must be in what it looked up (or in what
 *     the person typed): it can't bring in a tax figure or a deadline of its own. Only small talk
 *     and general help ("boil it for 2 days"), with nothing about tax or work in it, is let off;
 *   - links only open pages of this app, and only tasks and clients that exist;
 *   - the marks ("[S1]") become sources, and a tax rule is shown word for word beside them.
 */
import type { Doc } from "./knowledge";

const MONTHS = "Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec";
const MONTH = `(?:${MONTHS})[a-z]*`;

/** Days of the year in a text, as "28 Dec". */
function dates(text: string): string[] {
  const out: string[] = [];
  const add = (d: string, m: string) => out.push(`${Number(d)} ${m.slice(0, 3)}`);
  for (const m of text.matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?(?: of)? (${MONTH})\\b`, "g"))) add(m[1]!, m[2]!);
  for (const m of text.matchAll(new RegExp(`\\b(${MONTH}) (\\d{1,2})(?:st|nd|rd|th)?\\b(?! (?:${MONTHS}))`, "g"))) add(m[2]!, m[1]!);
  const names = MONTHS.split("|");
  for (const m of text.matchAll(/\b\d{4}-(\d{2})-(\d{2})\b/g)) add(m[2]!, names[Number(m[1]) - 1] ?? "?");
  for (const m of text.matchAll(/\b(\d{1,2})[/.](\d{1,2})(?:[/.]\d{2,4})?\b/g)) if (names[Number(m[2]) - 1]) add(m[1]!, names[Number(m[2]) - 1]!);
  return out;
}

const plain = (n: string) => String(Number(n.replace(/,/g, "")));
const TIMES: Record<string, number> = { million: 1_000_000, m: 1_000_000, thousand: 1_000, k: 1_000 };
const numbers = (text: string): string[] => [
  ...[...text.matchAll(/\d[\d,]*(?:\.\d+)?/g)].map((m) => plain(m[0])),
  ...[...text.matchAll(/(\d[\d,]*(?:\.\d+)?) ?(million|thousand|m|k)\b/gi)].map((m) => String(Number(plain(m[1]!)) * (TIMES[m[2]!.toLowerCase()] ?? 1))),
];

/** Amounts, percentages and lengths of time: the figures that matter in tax. */
function claims(text: string): { shown: string; n: string }[] {
  const out: { shown: string; n: string }[] = [];
  for (const m of text.matchAll(/\b(?:AED|Dhs?\.?|dirhams?) ?(\d[\d,]*(?:\.\d+)?)(?: ?(million|thousand|m|k)\b)?/gi)) out.push({ shown: m[0], n: String(Number(plain(m[1]!)) * (TIMES[(m[2] ?? "").toLowerCase()] ?? 1)) });
  for (const m of text.matchAll(/(\d[\d,]*(?:\.\d+)?)(?: ?(million|thousand|m|k))? ?(?:AED|dirhams?)\b/gi)) out.push({ shown: m[0], n: String(Number(plain(m[1]!)) * (TIMES[(m[2] ?? "").toLowerCase()] ?? 1)) });
  for (const m of text.matchAll(/(\d+(?:\.\d+)?) ?(?:%|per ?cent\b)/gi)) out.push({ shown: m[0], n: plain(m[1]!) });
  for (const m of text.matchAll(/\b(\d+)(?:[ -](?:business|working|calendar))?[ -](?:days?|weeks?|months?|years?)\b/gi)) out.push({ shown: m[0], n: plain(m[1]!) });
  return out;
}

const WORK = /\b(?:tax\w*|vat|ct|corporate|trn|tin|fta|federal|emara\w*|uae|emirates|law\w*|legal\w*|decree|cabinet|ministerial|regulations?|rules?|penalt\w*|fines?|thresholds?|deadlines?|due|limits?|fil(?:e|es|ed|ing)|returns?|refunds?|(?:de|re)?-?regist\w+|rates?|relief|exempt\w*|zero-rated|losses|profits?|income|revenue|transfer pricing|pillar|e-?invoic\w*|excise|customs|free ?zones?|qfzp|rulings?|audit\w*|records?|accounts?|licen[cs]e\w*|clients?|tasks?|invoices?|proposals?|fees?)\b/i;

/**
 * Could this be about tax or FinApt's work? Then every figure has to be looked up. When in doubt
 * the answer is yes: also for other alphabets, where these words can't be recognised.
 */
export const aboutWork = (text: string): boolean => WORK.test(text) || /(?!\p{Script=Latin})\p{L}/u.test(text);

/** The figures in an answer that are in none of the texts it was given. Empty = fine. */
export function unknownFigures(answer: string, given: readonly string[]): string[] {
  const text = given.join("\n");
  const known = new Set(numbers(text));
  const days = new Set(dates(text));
  const clean = answer.replace(/\]\([^)]*\)/g, "]"); // not the addresses of links
  return [...new Set([...claims(clean).filter((c) => !known.has(c.n)).map((c) => c.shown.trim()), ...dates(clean).filter((d) => !days.has(d))])];
}

const MARKS = /\s*\[(S\d+(?:\s*[,;]\s*S\d+)*)\]/g;

/** Takes the marks out of the text and says which parts they point at, in order. */
export function takeMarks(text: string, docs: ReadonlyMap<string, Doc>): { text: string; cited: Doc[] } {
  const cited: Doc[] = [];
  const clean = text.replace(MARKS, (_, marks: string) => {
    for (const m of marks.split(/[,;]/)) {
      const doc = docs.get(m.trim());
      if (doc && !cited.includes(doc)) cited.push(doc);
    }
    return "";
  });
  return { text: clean, cited };
}

/** A tax rule whose figure is in the answer although the answer didn't mark it. */
export function unmarkedRules(answer: string, docs: ReadonlyMap<string, Doc>, cited: readonly Doc[]): Doc[] {
  const marked = new Set(cited.flatMap((d) => claims(d.body).map((c) => c.n)));
  const said = new Set(claims(answer).filter((c) => c.n !== "0" && !marked.has(c.n)).map((c) => c.n));
  if (said.size === 0) return [];
  return [...docs.values()].filter((d) => d.source === "rule" && !cited.includes(d) && claims(d.body).some((c) => said.has(c.n))).slice(0, 3);
}

/** Keeps only links that open something in this app; of any other link only the words stay. */
export function checkLinks(text: string, open: (target: string) => string | null): string {
  return text.replace(/!?\[([^\]\n]+)\]\(([^)\s]*)\)/g, (_, label: string, target: string) => {
    const href = open(target);
    return href ? `[${label}](${href})` : label;
  });
}

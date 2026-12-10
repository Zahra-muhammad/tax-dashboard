/**
 * Finding people, clients, services and tasks from what someone typed. Pure.
 * Small spelling mistakes are accepted ("Sadf" finds Sadaf), but every possible match is
 * returned: with more than one, the assistant asks. It never picks for the person.
 */

const clean = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[’']s\b/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export const words = (s: string): string[] => clean(s).split(" ").filter(Boolean);

/** How many letters to change, add, drop or swap to turn one word into the other (stops counting after `max`). */
export function typos(a: string, b: string, max = 2): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min((prev[j] ?? 0) + 1, (row[j - 1] ?? 0) + 1, (prev[j - 1] ?? 0) + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, (prev2[j - 2] ?? 0) + 1);
      row.push(v);
    }
    prev2 = prev;
    prev = row;
  }
  return prev[b.length] ?? max + 1;
}

/** 3 = the same word, 2 = the start of it, 1 = a spelling mistake away, 0 = a different word. */
export function sameWord(typed: string, word: string): 0 | 1 | 2 | 3 {
  if (typed === word) return 3;
  if (typed.length >= 3 && word.startsWith(typed)) return 2;
  // numbers must be exact, and a mistake in the first letter makes another word (registration / deregistration)
  if (/\d/.test(typed) || /\d/.test(word) || typed[0] !== word[0] || typed.length < 4 || word.length < 4) return 0;
  return typos(typed, word) <= (Math.min(typed.length, word.length) >= 7 ? 2 : 1) ? 1 : 0;
}

/** Words that say nothing about WHICH company it is. */
const COMPANY_WORDS = new Set(["llc", "fze", "fzco", "fz", "dmcc", "ltd", "limited", "co", "company", "the", "client", "customer", "and", "of", "est", "l", "c"]);

/**
 * Every item whose name fits all the typed words, the closest first. A full name typed exactly
 * is that one item, even when a longer name starts the same.
 */
export function matchNames<T>(typed: string, items: readonly T[], namesOf: (item: T) => readonly (string | null | undefined)[], ignore: ReadonlySet<string> = COMPANY_WORDS): T[] {
  const all = words(typed);
  const asked = all.filter((w) => !ignore.has(w));
  const query = asked.length ? asked : all;
  if (query.length === 0) return [];
  const exact = items.filter((i) => namesOf(i).some((n) => n && clean(n) === all.join(" ")));
  if (exact.length) return exact;
  const scored: { item: T; score: number }[] = [];
  for (const item of items) {
    let best = 0;
    for (const name of namesOf(item)) {
      if (!name) continue;
      const parts = words(name);
      let score = 0;
      for (const q of query) {
        const s = Math.max(0, ...parts.map((p) => sameWord(q, p)));
        if (s === 0) {
          score = 0;
          break;
        }
        score += s;
      }
      best = Math.max(best, score);
    }
    if (best > 0) scored.push({ item, score: best });
  }
  return scored.sort((a, b) => b.score - a.score).map((s) => s.item);
}

// --------------------------------------------------------------------------- work

/** Filler in a description of work: "all the open CT return tasks of …". */
const WORK_FILLER = new Set([
  ..."a an all any the this that these those my our every everything some work works task tasks job jobs item items open of for from in on at with and to client clients company please which is are s".split(" "),
  ...["llc", "fze", "fzco", "dmcc", "ltd"],
]);

/** Other words for the same thing. Each typed word may be found as any of its alternatives. */
const SAME: Record<string, string[]> = {
  corporate: ["ct"],
  corporation: ["ct"],
  einvoicing: ["einv"],
  einvoice: ["einv"],
  invoicing: ["einv"],
  transfer: ["tp"],
  pricing: ["tp"],
  filing: ["return", "filing"],
  filings: ["return", "filing"],
  registrations: ["registration"],
  deregister: ["deregistration"],
  register: ["registration"],
};

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

export interface WorkItem {
  id: string;
  client: string;
  /** everything that describes it: service name and code, tax, type of work, period */
  about: string[];
  overdue: boolean;
  unassigned: boolean;
}

export interface WorkMatch {
  ids: string[];
  /** typed words that fit no task at all (so the question can name them) */
  unknown: string[];
}

/**
 * The tasks that fit a description: "registration work", "VAT returns for Falcon", "overdue CT
 * work", "unassigned tasks". Every word has to fit the task, so nothing is included by guess.
 */
export function matchWork(what: string, tasks: readonly WorkItem[]): WorkMatch {
  const typed = words(what);
  const onlyOverdue = typed.some((w) => w === "overdue" || w === "late");
  const onlyUnassigned = /\b(un-?assigned|not assigned|nobody|no one)\b/i.test(what);
  const skip = new Set(["overdue", "late", ...(onlyUnassigned ? ["unassigned", "un", "assigned", "not", "nobody", "no", "one", "has"] : [])]);
  const query = typed.filter((w) => !WORK_FILLER.has(w) && !skip.has(w) && w !== "tax");
  const prepared = tasks.map((t) => {
    const about = t.about.flatMap(words);
    // "returns" finds "return"; months are found by their short name ("Oct–Dec 2026")
    return { t, parts: [...new Set([...about, ...words(t.client)])] };
  });
  const fits = (q: string, parts: string[]): boolean => {
    const forms = new Set([q, ...(SAME[q] ?? [])]);
    if (q.length > 3 && q.endsWith("s")) forms.add(q.slice(0, -1));
    if (MONTHS.includes(q)) forms.add(q.slice(0, 3));
    return [...forms].some((f) => parts.some((p) => sameWord(f, p) > 0));
  };
  const pool = prepared.filter(({ t }) => (!onlyOverdue || t.overdue) && (!onlyUnassigned || t.unassigned));
  const ids = query.length === 0 && !onlyOverdue && !onlyUnassigned && !/\b(all|every|everything|open)\b/i.test(what) ? [] : pool.filter(({ parts }) => query.every((q) => fits(q, parts))).map(({ t }) => t.id);
  const unknown = ids.length ? [] : query.filter((q) => !prepared.some(({ parts }) => fits(q, parts)));
  return { ids, unknown };
}

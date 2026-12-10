/**
 * Layer 1: reading a typed command with plain patterns. No AI, no database, no guessing:
 * a sentence that fits no pattern is `null`, and the assistant says it didn't understand.
 */
import { parseDateQuery } from "../search/query";
import { addDays, isoWeekday, type IsoDate } from "../tax-rules/dates";
import type { Priority } from "../team/assign";

/** The parts of a request that can be said anywhere in it. */
export interface Extras {
  due: IsoDate | null;
  /** a date was given, or "no date" was said */
  dueKnown: boolean;
  /** a date that can't be read, or has passed: asked about, never changed silently */
  badDate: string | null;
  note: string | null;
  priority: Priority | null;
}

export type Command = Extras &
  (
    | { intent: "assign"; what: string | null; who: string | null }
    | { intent: "remind"; what: string | null; who: string | null }
    | { intent: "create_task"; service: string | null; client: string | null; who: string | null }
    | { intent: "overdue"; who: string | null; week: boolean }
    | { intent: "due_week"; who: string | null }
    | { intent: "show_client"; client: string | null }
    | { intent: "find_task"; what: string | null }
    | { intent: "find_any"; what: string }
    | { intent: "workload"; who: string | null }
    | { intent: "my_tasks" }
    | { intent: "notifications" }
    | { intent: "help_page" }
    | { intent: "how_to"; question: string | null }
    | { intent: "blocked"; question: string }
    | { intent: "cancel" }
    | { intent: "hello" }
  );

const WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];

/** "15 Dec", "16/12", "tomorrow", "Friday", "in 3 days". With no year, the next time that day comes. */
export function readDate(text: string, today: IsoDate): IsoDate | null {
  const t = text.trim().toLowerCase().replace(/^the /, "").replace(/ of /, " ");
  const wd = /^(?:this |next )?([a-z]{3,9})$/.exec(t);
  const day = wd ? WEEKDAYS.findIndex((d) => d === wd[1] || d.slice(0, 3) === wd[1]) : -1;
  if (day >= 0) {
    const ahead = (day + 1 - isoWeekday(today) + 7) % 7;
    return addDays(today, ahead === 0 ? 7 : ahead);
  }
  const inDays = /^in (\d{1,3}) (day|week)s?$/.exec(t);
  if (inDays) return addDays(today, Number(inDays[1]) * (inDays[2] === "week" ? 7 : 1));
  const d = parseDateQuery(t, today);
  if (d?.kind !== "day") return null;
  // "9 Jan" said in December is next January
  const hasYear = /\d{4}|[/.-]\d{1,2}[/.-]\d{2}$/.test(t);
  if (!hasYear && d.date < today && !/yesterday/.test(t)) {
    const next = parseDateQuery(`${d.date.slice(8)}/${d.date.slice(5, 7)}/${Number(d.date.slice(0, 4)) + 1}`, today);
    return next?.kind === "day" ? next.date : null;
  }
  return d.date;
}

const DATE_WORDS =
  "(?:the )?(?:in \\d{1,3} (?:day|week)s?|(?:this |next )?(?:mon|tues|wednes|thurs|fri|satur|sun)day|today|tomorrow|yesterday|\\d{4}-\\d{1,2}-\\d{1,2}|\\d{1,2}[/.-]\\d{1,2}(?:[/.-]\\d{2,4})?|\\d{1,2}(?:st|nd|rd|th)?(?: of)? (?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?(?:,? \\d{4})?|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* \\d{1,2}(?:st|nd|rd|th)?(?:,? \\d{4})?)";
const BY_DATE = new RegExp(`[,;.]?\\s*\\b(?:and )?(?:please )?(?:(?:to be )?(?:done|finished|completed|finish|complete)(?: it| them)? )?(?:by|before|until|due(?: on| by| date)?:?|finish by|with (?:a )?(?:due|finish(?:-| )by) date(?: of)?)\\s+(${DATE_WORDS})\\b`, "i");
const BARE_DATE = new RegExp(`^(?:on )?(${DATE_WORDS})$`, "i");
const NO_DATE = /\b(?:no|without(?: a| any)?|skip(?: the)?)\s+(?:(?:due|finish(?:-| )by)\s+)?(?:date|deadline)\b/i;
const NO_NOTE = /\b(?:and )?(?:no|without(?: a| any)?|skip(?: the)?)\s+note\b/i;

/** Takes the date, note and priority out of a sentence, and gives back what is left. */
export function takeExtras(text: string, today: IsoDate, bare = false): { rest: string; extras: Extras } {
  let rest = text.trim();
  const extras: Extras = { due: null, dueKnown: false, badDate: null, note: null, priority: null };

  const note = /[,;.]?\s*\b(?:and )?(?:(?:add|with)(?: the| a)? )?(?:note|message)\s*:?\s+["“]?(.+?)["”]?\s*$/i.exec(rest) ?? /[,;.]?\s+saying:?\s+["“]?(.+?)["”]?\s*$/i.exec(rest);
  if (note?.[1] && !NO_NOTE.test(note[0])) {
    extras.note = note[1].trim().slice(0, 500);
    rest = rest.slice(0, note.index).trim();
  }
  rest = rest.replace(NO_NOTE, " ").trim();

  if (NO_DATE.test(rest)) {
    extras.dueKnown = true;
    rest = rest.replace(NO_DATE, " ").trim();
  }
  const by = BY_DATE.exec(rest) ?? (bare ? BARE_DATE.exec(rest.replace(/[.!]$/, "")) : null);
  if (by?.[1]) {
    const d = readDate(by[1], today);
    if (d && d >= today) {
      extras.due = d;
      extras.dueKnown = true;
    } else extras.badDate = by[1];
    rest = rest.replace(by[0], " ").trim();
  }

  const pr = /[,;.]?\s*\b(?:(?:as|it(?:'s| is)|with|mark(?:ed)? (?:as|it))\s+)?(urgent(?:ly)?|(high|normal)(?: |-)priority|priority:?\s*(urgent|high|normal))\b/i.exec(rest);
  if (pr) {
    const p = (pr[2] ?? pr[3] ?? "urgent").toLowerCase();
    extras.priority = p === "high" ? "high" : p === "normal" ? "normal" : "urgent";
    rest = rest.replace(pr[0], " ").trim();
  }
  return { rest: rest.replace(/\s+/g, " ").replace(/\s+([,;.?!])/g, "$1").replace(/[,;.\s]+$/, "").replace(/\b(?:and|with)$/i, "").trim(), extras };
}

const orNull = (s: string | undefined | null): string | null => {
  const t = (s ?? "").trim().replace(/^[,:\s]+|[,:\s]+$/g, "");
  return t || null;
};
/** "me", "myself" → the person asking */
export const ME = "me";
const person = (s: string | undefined | null): string | null => {
  const t = orNull(s)?.replace(/^(?:to|for)\s+/i, "") ?? null;
  return t && /^(?:me|myself|my ?self|i)$/i.test(t) ? ME : t;
};

const POLITE = /^(?:(?:hi|hello|hey|ok|okay|please|pls|kindly|so|and)\b[,!.]?\s*)+/i;
const ASKING = /^(?:can|could|would|will)\s+you\s+(?:please\s+)?|^i\s+(?:want|need|would like|'d like)\s+(?:you\s+)?to\s+|^let'?s\s+/i;

/** Things it never does itself: filing, sending to clients, deleting, approving, rules, fees, money. */
const BLOCKED =
  /^(?:file|submit|delete|remove|erase|archive|approve|reject|accept|sign off|sign-off|raise|issue|pay|refund|e-?mail|send|change|update|edit|set|confirm|cancel|skip|close|upload|export|import|register|deregister|mark|move|stop|add|make|create|reset|invite|record|log|renew)\b/i;

export function parseCommand(input: string, today: IsoDate): Command | null {
  const raw = input.trim().replace(/\s+/g, " ").slice(0, 1000);
  if (!raw) return null;
  const none: Extras = { due: null, dueKnown: false, badDate: null, note: null, priority: null };
  if (/^(?:cancel|never ?mind|stop|forget it|start again|no thanks?)[.! ]*$/i.test(raw)) return { intent: "cancel", ...none };
  if (/^(?:hi|hello|hey|salam|good (?:morning|afternoon|evening)|thanks?(?: you)?)[.! ]*$/i.test(raw)) return { intent: "hello", ...none };
  const text = raw.replace(POLITE, "").replace(ASKING, "").replace(POLITE, "").replace(/[?!.]+$/, "").trim();
  const low = text.toLowerCase();

  if (/^(?:help|help (?:me )?with this page|explain (?:this|the) page|what (?:is|does) this page(?: do| for)?|this page|what can i do here)$/.test(low)) return { intent: "help_page", ...none };
  if (/^(?:how do i…?|how do i\.*|how to|how)$/.test(low)) return { intent: "how_to", question: null, ...none };

  // "What's overdue (this week)", "overdue work of Priya", "what is due this week"
  const listAsk = /^(?:what(?:'s|s| is| are)?|which|show|list|find|see|any(?:thing)?|is (?:there )?anything|do (?:i|we) have)\b/.test(low) || /^(?:overdue|late|due)\b/.test(low) || /^my\b/.test(low);
  const isHow = /^(?:how|why|when|where|explain|can i|should i|what (?:does|happens|do i)|what is the (?:penalty|fine|deadline|rate|threshold|rule))\b/.test(low);
  if (listAsk && !isHow && /\b(?:overdue|late)\b/.test(low) && !/\b(?:penalt|fine|rule|invoice)/.test(low)) {
    const who = /\bmy\b|\b(?:for|do) (?:me|i)\b/.test(low) ? ME : person(/\b(?:for|of|by|with)\s+(?!this\b)(.+?)(?:\s+this week)?$/i.exec(text)?.[1]);
    return { intent: "overdue", who, week: /\bthis week\b/.test(low), ...none };
  }
  if (listAsk && !isHow && /\bdue\b.*\b(?:this week|today|soon|next)\b/.test(low)) {
    return { intent: "due_week", who: /\bmy\b|\bfor me\b/.test(low) ? ME : person(/\b(?:for|of|by)\s+(?!this\b)(.+?)(?:\s+this week)?$/i.exec(text)?.[1]), ...none };
  }

  if (/^(?:(?:show|list|see|what are|open)\s+)?(?:me\s+)?my (?:open )?(?:tasks?|work|jobs?)$|^what (?:should|do) i (?:have to )?(?:do|work on)(?: (?:today|now|next))?$/.test(low)) return { intent: "my_tasks", ...none };
  if (/^(?:(?:show|list|see|open|any|what are)\s+)?(?:me\s+)?(?:my |the |new )*(?:notifications?|updates?|news)$|^what(?:'s|s| is) new$/.test(low)) return { intent: "notifications", ...none };

  // workload: "who is free", "workload of Priya", "what is Priya working on"
  const on = /^what(?:'s|s| is)\s+(.+?)\s+(?:working on|doing|busy with)$/i.exec(text);
  if (on) return { intent: "workload", who: person(on[1]), ...none };
  const load = /^(?:(?:show|see|what(?:'s|s| is)|how is)\s+)?(?:me\s+)?(?:the\s+)?(?:(.+?)(?:'s|’s)\s+)?(?:team(?:'s)?\s+)?workload(?:\s+(?:of|for)\s+(.+))?$/i.exec(text);
  if (load) return { intent: "workload", who: /^(?:the )?(?:team|everyone|everybody|all)$/i.test(load[2] ?? load[1] ?? "") ? null : person(load[2] ?? (load[1] && /^my$/i.test(load[1]) ? ME : load[1])), ...none };
  if (/^who (?:is|has|can)\b.*\b(?:free|busy|time|least|most|available|take)\b/.test(low)) return { intent: "workload", who: null, ...none };

  // assign / reassign / give … to …
  const assign = /^(?:re-?assign|assign|give|hand over|hand|transfer|allocate|pass)\b\s*(.*)$/i.exec(text);
  if (assign && !/^transfer pricing\b/i.test(text)) {
    const { rest, extras } = takeExtras(assign[1] ?? "", today);
    const cut = rest.toLowerCase().lastIndexOf(" to ");
    const starts = /^to\s+(.+)$/i.exec(rest);
    const what = starts ? null : cut >= 0 ? rest.slice(0, cut) : rest;
    const who = starts ? starts[1] : cut >= 0 ? rest.slice(cut + 4) : null;
    const plain = orNull(what);
    return { intent: "assign", what: plain && /^(?:work|tasks?|some work|something|jobs?)$/i.test(plain) ? null : plain, who: person(who), ...extras };
  }

  // remind Priya about …
  const remind = /^(?:remind|nudge|ping|send (?:a |an |the )?(?:internal )?reminder(?: to)?)\b\s*(.*)$/i.exec(text);
  if (remind) {
    if (/\b(?:client|customer)\b/i.test((remind[1] ?? "").split(/\babout\b/i)[0] ?? "")) return { intent: "blocked", question: text, ...none };
    const { rest, extras } = takeExtras(remind[1] ?? "", today);
    const m = /^(.*?)\s*\b(?:about|regarding|on|of|for|to (?:do|finish|file|complete|check|update))\b\s*(.*)$/i.exec(rest);
    return { intent: "remind", who: person(m ? m[1] : rest), what: orNull(m?.[2]), ...extras };
  }

  // create a VAT return task for Falcon
  const create = /^(?:create|add|make|open|start|set up|new)\s+(?:a |an |the )?(?:new )?(.*)$/i.exec(text);
  if (create && !/\b(?:client|proposal|invoice|user|login|rule|holiday|contact|bundle|template|note|comment|document|calculation|service)\b(?!.*\btask\b)/i.test((create[1] ?? "").split(/\bfor\b/i)[0] ?? "") && (/\btask\b/i.test(text) || /\bfor\b/i.test(create[1] ?? ""))) {
    const { rest, extras } = takeExtras(create[1] ?? "", today);
    const given = /[,;.]?\s*\b(?:and\s+)?(?:(?:assign(?:ed)?|give|given)(?: it)? to|for person)\s+(.+)$/i.exec(rest);
    const body = given ? rest.slice(0, given.index) : rest;
    const at = body.toLowerCase().search(/\bfor\b/);
    const service = (at >= 0 ? body.slice(0, at) : body).replace(/\b(?:tasks?|work|job)\b/gi, " ").replace(/\s+/g, " ");
    return { intent: "create_task", service: orNull(service), client: at >= 0 ? orNull(body.slice(at + 3)) : null, who: person(given?.[1]), ...extras };
  }

  if (isHow || /^(?:what|which|who|is|are|does|do)\b/.test(low)) return { intent: "how_to", question: text, ...none };

  // show / find
  const show = /^(?:show|find|search(?: for)?|look ?up|go to|where is|open|list|see)\s+(?:me\s+)?(.*)$/i.exec(text);
  if (show) {
    const what = orNull((show[1] ?? "").replace(/^(?:a|an|the|all(?: the)?)\s+/i, ""));
    if (!what || /^(?:clients?|compan(?:y|ies)|customers?)$/i.test(what)) return { intent: "show_client", client: null, ...none };
    if (/^tasks?$|^work$/i.test(what)) return { intent: "find_task", what: null, ...none };
    const client = /^(?:client|company|customer)\s+(.+)$/i.exec(what) ?? /^(.+?)\s+(?:client|company|profile|details)$/i.exec(what);
    if (client) return { intent: "show_client", client: orNull(client[1]), ...none };
    if (/\b(?:tasks?|work|returns?|registrations?|deregistrations?|amendments?|refunds?|filings?|overdue|unassigned)\b/i.test(what)) return { intent: "find_task", what, ...none };
    return { intent: "find_any", what, ...none };
  }

  if (BLOCKED.test(text)) return { intent: "blocked", question: text, ...none };
  return null;
}

/** An answer to "Which ones?": "all", "1 and 3", "2-4", with or without a date and a note. */
export interface Answer extends Extras {
  all: boolean;
  numbers: number[];
  yes: boolean;
  no: boolean;
  /** what is left after the numbers, date and note */
  rest: string;
}

export function parseAnswer(input: string, today: IsoDate): Answer {
  const { rest, extras } = takeExtras(input.trim().replace(/\s+/g, " ").slice(0, 1000), today, true);
  let left = rest.replace(/^(?:please|ok|okay|yes please)\b[, ]*/i, "").trim();
  const all = /^(?:all(?: of them| of these)?|both|every(?:thing| one)?|all \d+)\b/i.test(left);
  if (all) left = left.replace(/^(?:all(?: of them| of these| \d+)?|both|every(?:thing| one)?)\b/i, "").trim();
  const numbers = new Set<number>();
  const listed = /^(?:(?:numbers?|no\.?|only|just|#)\s*)*((?:#?\d{1,3}\s*(?:-|–|to|,|and|&|\+)?\s*)+)(?=$|[^\d/a-z])/i.exec(left);
  if (!all && listed?.[1]) {
    for (const m of listed[1].matchAll(/(\d{1,3})(?:\s*(?:-|–|to)\s*(\d{1,3}))?/gi)) {
      const from = Number(m[1]);
      const to = m[2] ? Number(m[2]) : from;
      for (let i = from; i <= Math.min(to, from + 100); i++) numbers.add(i);
    }
    left = left.slice(listed[0].length).trim();
  }
  return {
    ...extras,
    all,
    numbers: [...numbers],
    yes: /^(?:yes|y|yep|sure|ok|okay|confirm|go ahead)$/i.test(rest),
    no: /^(?:no|n|nope|none|skip)$/i.test(rest),
    rest: left.replace(/^[,;.\s]+/, ""),
  };
}

/**
 * What the assistant may answer from: our own guide, the go-live checklist, the tax rules and the
 * services. Pure search by words, so it works with no AI model. If nothing fits well enough the
 * answer is "I don't know"; a near miss is never offered as an answer.
 */
import { formatRuleValue } from "../tax-rules/format";
import { formatDate, type IsoDate } from "../tax-rules/dates";
import { REFERENCE_STATUS_LABEL, type TaxRule } from "../tax-rules/rules";
import { words } from "./match";

export interface Doc {
  source: "guide" | "checklist" | "rule" | "service";
  /** unique within its source: "clients#how-to-add-a-client", a rule's key, a service's code */
  ref: string;
  title: string;
  heading: string;
  body: string;
  /** the page of the app it belongs to */
  link: string | null;
  order: number;
}

export const docKey = (d: Pick<Doc, "source" | "ref">): string => `${d.source}:${d.ref}`;

// ---------------------------------------------------------------- reading the files

export interface GuidePage {
  title: string;
  /** addresses it explains; "/tasks/*" = any page under it */
  pages: string[];
  docs: Doc[];
}

const slug = (s: string) => words(s).join("-");

/**
 * One guide file. The first lines are `# Title` and `Page: /address, /other/*`; every `##`
 * heading after that is one answer.
 */
export function parseGuide(file: string, markdown: string): GuidePage {
  const lines = markdown.replace(/^﻿/, "").replace(/\r\n?/g, "\n").split("\n");
  const name = file.replace(/\.md$/i, "");
  const parts: { heading: string; body: string[] }[] = [];
  let title = name;
  let pages: string[] = [];
  for (const line of lines) {
    const h1 = /^#\s+(.+)$/.exec(line);
    const h2 = /^##\s+(.+)$/.exec(line);
    const page = /^Page:\s*(.+)$/i.exec(line);
    if (h1?.[1]) title = h1[1].trim();
    else if (h2?.[1]) parts.push({ heading: h2[1].trim(), body: [] });
    else if (page?.[1] && parts.length === 0) pages = page[1].split(",").map((p) => p.trim()).filter((p) => p.startsWith("/"));
    else parts.at(-1)?.body.push(line);
  }
  const link = pages.find((p) => !p.includes("*")) ?? null;
  const docs = parts
    .map((p, order): Doc => ({ source: "guide", ref: `${name}#${slug(p.heading)}`, title, heading: p.heading, body: p.body.join("\n").trim(), link, order }))
    .filter((d) => d.body);
  return { title, pages, docs };
}

/** The go-live checklist, one part per `##` heading. */
export function parseChecklist(markdown: string): Doc[] {
  return parseGuide("go-live", markdown).docs.map((d) => ({ ...d, source: "checklist" as const, title: "Go-live checklist", link: null }));
}

/** The guide page for an address: the longest match wins ("/settings/rules" before "/settings/*"). */
export function guideFor(path: string, guides: readonly GuidePage[]): GuidePage | null {
  const clean = path.split(/[?#]/)[0] ?? path;
  let best: { g: GuidePage; n: number } | null = null;
  for (const g of guides) {
    for (const p of g.pages) {
      const root = p.replace(/\/?\*$/, "");
      const hit = p.endsWith("*") ? clean === root || clean.startsWith(`${root}/`) : clean === p;
      const n = root.length + (p.endsWith("*") ? 0 : 1);
      if (hit && (!best || n > best.n)) best = { g, n };
    }
  }
  return best?.g ?? null;
}

// --------------------------------------------------------------- rules and services

export interface RuleText extends TaxRule {
  explanation: string | null;
}

const inForce = (r: TaxRule, on: IsoDate) => r.effectiveFrom <= on && (r.effectiveTo === null || on <= r.effectiveTo);

/** A rule exactly as Settings → Tax rules shows it. Only versions in force today; others are mentioned. */
export function ruleDocs(rules: readonly RuleText[], today: IsoDate): Doc[] {
  return rules
    .filter((r) => inForce(r, today))
    .map((r, order) => {
      const others = rules.some((x) => x.key === r.key && x !== r);
      const status = REFERENCE_STATUS_LABEL[r.referenceStatus ?? "stated"];
      const facts = [
        `In force from ${formatDate(r.effectiveFrom)}${r.effectiveTo ? ` to ${formatDate(r.effectiveTo)}` : ""}.`,
        r.legalReference ? `Legal reference: ${r.legalReference}.` : "No legal reference yet.",
        r.confirmedByTaxTeam ? "Confirmed by the tax team." : "Not yet confirmed by the tax team.",
        status ? `${status}.` : null,
        others ? "Other dates have their own version of this rule." : null,
      ];
      return {
        source: "rule" as const,
        ref: r.key,
        title: "Tax rules",
        heading: r.name,
        body: [`${r.name}: ${formatRuleValue(r.value, r.unit)}`, r.explanation, facts.filter(Boolean).join(" ")].filter(Boolean).join("\n"),
        link: r.id ? `/settings/rules#rule-${r.id}` : "/settings/rules",
        order,
      };
    });
}

export interface ServiceInfo {
  id: string;
  code: string;
  name: string;
  shortName: string;
  tax: "CT" | "VAT" | "TP" | "EINV" | "P2";
  enabled: boolean;
  trackerCode: string;
  trackerName: string;
  stages: string[];
  expectedDays: number | null;
  ruleType: string | null;
  eventLabel: string | null;
  deadlineText: string | null;
}

const TAX_HREF: Record<ServiceInfo["tax"], string> = { CT: "/services/ct", VAT: "/services/vat", TP: "/services/tp", EINV: "/services/einvoicing", P2: "/services/pillar-two" };

export function serviceDocs(services: readonly ServiceInfo[]): Doc[] {
  return services.map((s, order) => ({
    source: "service" as const,
    ref: s.code,
    title: "Services",
    heading: `${s.code} ${s.name}`,
    body: [
      `${s.code} ${s.name}${s.enabled ? "" : " (on hold: no tasks can be created yet)"}`,
      s.stages.length ? `Stages: ${s.stages.join(" → ")}.` : null,
      s.expectedDays ? `Usually takes about ${s.expectedDays} days.` : null,
      s.deadlineText ? `Legal deadline: ${s.deadlineText}` : null,
    ]
      .filter(Boolean)
      .join("\n"),
    link: TAX_HREF[s.tax],
    order,
  }));
}

// ------------------------------------------------------------------------- search

const STOP = new Set(
  "a an the this that these those i me my we our us you your it its is are was be been do does did how what when where which who why whom can could should would will shall may must to of for in on at by with from and or if then so as not no there here have has had need want get got please tell explain show mean means work works use used using about much many long way tax let any some am into out up s t m someone somebody something person people".split(" "),
);
/** Different words for the same thing (after shortening to 6 letters). */
const ALIAS: Record<string, string> = {
  corpor: "ct",
  fine: "penalt",
  pay: "paymen",
  paid: "paymen",
  payabl: "paymen",
  filed: "file",
  filing: "file",
  quote: "propos",
  quotat: "propos",
  bill: "invoic",
  billin: "invoic",
  custom: "client",
  compan: "client",
  create: "add",
  creati: "add",
  make: "add",
  give: "assign",
  reassi: "assign",
  alert: "notifi",
  bell: "notifi",
  remove: "archiv",
  delete: "archiv",
  deleti: "archiv",
  excel: "import",
  spread: "import",
  limit: "thresh",
  percen: "rate",
};

/** Shortens a word so that "registration", "registered" and "register" are the same. */
function stem(w: string): string {
  const plain = w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w;
  const s = plain.slice(0, 6);
  return ALIAS[plain] ?? ALIAS[s] ?? s;
}

const stems = (text: string): string[] => words(text.replace(/\be-?invoic(?:es?|ing)\b/gi, "einvoicing").replace(/\bsmall business relief\b/gi, "small business relief sbr")).map((w) => (w === "einvoicing" ? "einv" : stem(w)));

export interface Found {
  doc: Doc;
  /** share of the question's words (rare words count more) that this part covers, 0 to 1 */
  coverage: number;
  score: number;
}

/** How much of the question an answer must cover. */
export const ENOUGH = 0.62;
/** A local model's "same meaning" score (0 to 1) from which a part counts even with other words. */
const SAME_MEANING = 0.74;

const HOW = /^\s*(?:how (?:do|can|to|should)|where|can i)\b/i;
const FIGURE = /\b(?:rate|threshold|penalt\w*|fines?|limit|how much|how many|deadline|when|due|within|percent\w*|law|legal)\b/i;

/**
 * The parts that answer a question, best first; empty = "I don't know". `similar` holds a local
 * model's scores when there is one; without it the words alone decide. `enough` is lower for
 * Claude, which reads the parts and judges for itself whether they answer the question.
 */
export function search(question: string, docs: readonly Doc[], similar?: ReadonlyMap<string, number> | null, enough = ENOUGH): Found[] {
  const asked = [...new Set(stems(words(question.replace(/\be-?invoic(?:es?|ing)\b/gi, "einvoicing")).filter((w) => !STOP.has(w)).join(" ")))];
  if (asked.length === 0 || docs.length === 0) return [];
  const prepared = docs.map((d) => ({ d, head: new Set(stems(d.heading)), title: new Set(stems(d.title)), body: new Set(stems(d.body)) }));
  const weight = new Map(
    asked.map((q) => {
      const n = prepared.filter((p) => p.head.has(q) || p.title.has(q) || p.body.has(q)).length;
      return [q, Math.log(1 + (prepared.length - n + 0.5) / (n + 0.5))];
    }),
  );
  const total = asked.reduce((s, q) => s + (weight.get(q) ?? 0), 0) || 1;
  const how = HOW.test(question);
  const figure = FIGURE.test(question);
  return prepared
    .map(({ d, head, title, body }): Found => {
      let covered = 0;
      let points = 0;
      for (const q of asked) {
        const w = weight.get(q) ?? 0;
        const field = head.has(q) ? 3 : title.has(q) ? 2 : body.has(q) ? 1 : 0;
        if (field) covered += w;
        points += w * field;
      }
      const coverage = covered / total;
      // a long heading that only shares some words is a weaker fit than a short one
      const tight = asked.filter((q) => head.has(q)).length / Math.max(head.size, 1);
      const meaning = similar?.get(docKey(d)) ?? 0;
      // "how do I FILE a return": a heading about the same thing to do beats one about the same things
      const deed = how && d.source === "guide" && asked[0] !== undefined && head.has(asked[0]) ? 0.25 : 0;
      const kind = (how && d.source === "guide") || (figure && !how && d.source === "rule") ? 1.35 : d.source === "checklist" ? 0.8 : 1;
      return {
        doc: d,
        coverage: meaning >= SAME_MEANING ? Math.max(coverage, ENOUGH) : coverage,
        score: (points / (3 * total) + 0.25 * tight + deed + 0.6 * Math.max(0, meaning - 0.5)) * kind,
      };
    })
    .filter((f) => f.coverage >= enough)
    .sort((a, b) => b.score - a.score || a.doc.order - b.doc.order);
}

/**
 * What to show: the best part, and for rules every rule that fits as well ("CT rate" is two
 * rules: 0% and 9%). At most `max`.
 */
export function pickAnswer(found: readonly Found[], max = 4): Doc[] {
  const top = found[0];
  if (!top) return [];
  if (top.doc.source !== "rule") return [top.doc];
  return found
    .filter((f) => f.doc.source === "rule" && f.coverage >= top.coverage - 0.02 && f.score >= top.score * 0.8)
    .slice(0, max)
    .map((f) => f.doc);
}

/**
 * The guide part that explains how to do something by hand ("file the VAT return of Falcon").
 * Names and other words the guide never uses don't count, but the heading must be about the
 * same thing to do.
 */
export function explain(request: string, docs: readonly Doc[], similar?: ReadonlyMap<string, number> | null): Doc | null {
  const asked = words(request).filter((w) => !STOP.has(w));
  const verb = asked[0];
  if (!verb) return null;
  const guide = docs.filter((d) => d.source === "guide" && /^how\b/i.test(d.heading));
  const known = new Set(guide.flatMap((d) => [...stems(d.heading), ...stems(d.title)]));
  const about = asked.filter((w) => stems(w).some((s) => known.has(s)));
  return search(`how to ${about.join(" ")}`, guide, similar).find((f) => stems(f.doc.heading).includes(stem(verb)))?.doc ?? null;
}

/** Where an answer comes from, as shown under it. */
export function sourceLabel(d: Doc): string {
  if (d.source === "rule") return `Tax rule: ${d.heading}`;
  if (d.source === "service") return `Service: ${d.heading}`;
  if (d.source === "checklist") return `Go-live checklist: ${d.heading}`;
  return `Guide: ${d.title} › ${d.heading}`;
}

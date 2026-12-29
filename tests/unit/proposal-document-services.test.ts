/**
 * Proposals other than CT return filing in the approved design (user, 29 Dec 2026): a fake
 * Corporate Tax Registration + Corporate Tax Amendment proposal, with the tax team's real scope
 * wording (Settings → Services, from the 8 Dec 2026 migration). Both files have the same pages;
 * the general pages keep the approved wording word for word; the letter names the services
 * where the CT filing letter says "CIT filing"; each scope line is on its service's page; no CT
 * filing sentence appears; the app's stand-in sentences are never printed, so with no
 * assumptions written there is no "Assumptions and Limitations" page.
 *
 * Set PROPOSAL_CHECK_DIR to also write the two files there.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import JSZip from "jszip";
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { buildProposalPdf } from "@/lib/proposals/document/build-pdf";
import { buildProposalPptx } from "@/lib/proposals/document/build-pptx";
import { documentFileBase, proposalDocData, textLines, type ProposalDocData, type ProposalDocSource } from "@/lib/proposals/document/data";
import { servicesPlan } from "@/lib/proposals/document/services-plan";
import * as T from "@/lib/proposals/document/wording";
import { STANDARD_ASSUMPTION, STANDARD_EXCLUSION, defaultWording } from "@/lib/proposals/wording";
import { isoDate } from "@/lib/tax-rules/dates";

const MIGRATION = readFileSync(path.join(process.cwd(), "supabase", "migrations", "20261208000100_services_scope_from_tax_team.sql"), "utf8");
/** The tax team's scope for a service, as the migration stores it. */
function scopeOf(code: string): string {
  // one statement: the text between its own $q$ marks (never across another service's)
  const m = new RegExp(`set scope_text = \\$q\\$((?:(?!\\$q\\$)[\\s\\S])*)\\$q\\$ where code = '${code.replace(".", "\\.")}'`).exec(MIGRATION);
  if (!m?.[1]) throw new Error(`No scope for ${code}`);
  return m[1];
}

const CLIENT = "Demo Test Electronics LLC";
const SERVICES = [
  { code: "CT-1.1", name: "Corporate Tax Registration", tax: "CT" },
  { code: "CT-1.3", name: "Corporate Tax Amendment", tax: "CT" },
];

function source(): ProposalDocSource {
  const wording = defaultWording(
    CLIENT,
    "advance_100",
    SERVICES.map((s) => ({ ...s, scope_text: scopeOf(s.code), assumptions_text: null, exclusions_text: null, checklist: [] })),
  );
  return {
    ref_no: "FA-TAX-2026-0004",
    payment_term: "advance_100",
    vat_rate_bp: 500,
    vat_fils: 100_000,
    total_fils: 2_100_000,
    letter_ref: null,
    letter_date: "2026-12-29",
    licence_authority: "Test Licensing Authority",
    licence_no: "TEST-201",
    business_activities: "Trading of Electronics",
    tax_year: null,
    payment_terms_text: null,
    timeline: null,
    signatory_name: "Test Signatory",
    signatory_title: "Partner",
    client: { legal_name: CLIENT, trade_license_no: null, financial_year_end_month: 12, financial_year_end_day: 31 },
    lines: SERVICES.map((s) => ({ description: s.name, line_total_fils: 1_000_000, service: s })),
    signatoryDefaults: { name: null, title: null },
    wording,
  };
}

const squash = (s: string) => s.replace(/\s+/g, "");
const XML_ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

async function pdfPages(bytes: Uint8Array): Promise<string[]> {
  const g = globalThis as { pdfjsWorker?: unknown };
  g.pdfjsWorker ??= await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
  const lib = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await lib.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, useSystemFonts: false, verbosity: 0, disableFontFace: true }).promise;
  try {
    const out: string[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const content = await (await doc.getPage(n)).getTextContent();
      out.push(squash(content.items.map((it) => ("str" in it ? it.str : "")).join("")));
    }
    return out;
  } finally {
    await doc.destroy();
  }
}

async function pptxSlides(bytes: Buffer): Promise<string[]> {
  const zip = await JSZip.loadAsync(bytes);
  const names = Object.keys(zip.files)
    .map((n) => /^ppt\/slides\/slide(\d+)\.xml$/.exec(n))
    .filter((m): m is RegExpExecArray => m !== null)
    .sort((a, b) => Number(a[1]) - Number(b[1]));
  return Promise.all(
    names.map(async (m) => {
      const xml = await zip.file(m[0])!.async("string");
      return squash([...xml.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((t) => (t[1] ?? "").replace(/&(\w+);/g, (e, k: string) => XML_ENTITIES[k] ?? e)).join(""));
    }),
  );
}

let data: ProposalDocData;
let pdf: string[];
let pptx: string[];

beforeAll(async () => {
  const built = proposalDocData(source(), isoDate("2026-12-29"));
  if (!built.ok) throw new Error(built.problems.join(" "));
  data = built.data;
  const [pdfBytes, pptxBytes] = await Promise.all([buildProposalPdf(data), buildProposalPptx(data)]);
  [pdf, pptx] = await Promise.all([pdfPages(pdfBytes), pptxSlides(pptxBytes)]);
  const dir = process.env.PROPOSAL_CHECK_DIR;
  if (dir) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, `${documentFileBase(data)}.pdf`), pdfBytes);
    writeFileSync(path.join(dir, `${documentFileBase(data)}.pptx`), pptxBytes);
  }
}, 120_000);

describe("a Corporate Tax Registration + Amendment proposal in the approved design", () => {
  it("is a services proposal of Corporate Tax, named after its tax", () => {
    expect(data.kind).toBe("services");
    expect(data.taxLabel).toBe("Corporate Tax");
    expect(documentFileBase(data)).toBe(`Corporate Tax Proposal - ${CLIENT}`);
    expect(data.services.map((s) => s.name)).toEqual(["Corporate Tax Registration", "Corporate Tax Amendment"]);
    expect(data.services[0]?.scope).toEqual(textLines(scopeOf("CT-1.1")));
  });

  it("the PDF and the PowerPoint have the same pages, as many as the plan says", () => {
    const plan = servicesPlan(data);
    expect(pdf).toHaveLength(plan.pages.last);
    expect(pptx).toHaveLength(plan.pages.last);
  });

  it("the letter names the services where the CT filing letter says CIT filing; the rest is word for word", () => {
    const [p1, p2, p3] = T.letterParagraphs(CLIENT);
    const named = p1.replace("CIT filing", "Corporate Tax Registration and Corporate Tax Amendment");
    for (const pages of [pdf, pptx]) {
      for (const piece of [T.DEAR, named, p2, p3]) expect(pages[1]).toContain(squash(piece));
      for (const piece of T.CLOSING) expect(pages[2]).toContain(squash(piece));
      expect(pages[0]).toContain(squash(T.COVER_TITLE));
      expect(pages[0]).toContain(squash(CLIENT));
    }
  });

  it("the contents list its own sections with their real pages", () => {
    const plan = servicesPlan(data);
    for (const pages of [pdf, pptx]) {
      for (const [n, t, p] of plan.contents.rows) expect(pages[3]).toContain(squash(`${n}${t}${p}`));
      expect(pages[plan.pages.requirements - 1]).toContain(squash("Your Requirements"));
      expect(pages[plan.pages.scope - 1]).toContain(squash("Scope of Work"));
      expect(pages[plan.pages.fees - 1]).toContain(squash("Professional Fees"));
    }
  });

  it("each scope line is on its service's page", () => {
    for (const pages of [pdf, pptx]) {
      const all = pages.join("");
      for (const s of data.services) for (const line of s.scope) expect(all).toContain(squash(line));
    }
  });

  it("nothing written under assumptions or exclusions: no Assumptions page, and none of the app's stand-in sentences", () => {
    expect(data.assumptions).toEqual([]);
    expect(servicesPlan(data).assumptionPages).toEqual([]);
    for (const pages of [pdf, pptx]) {
      const all = pages.join("");
      for (const piece of [T.ASSUMPTIONS_TITLE, STANDARD_ASSUMPTION, STANDARD_EXCLUSION]) expect(all).not.toContain(squash(piece));
    }
  });

  it("keeps the fees and terms pages word for word, with a Corporate Tax footer", () => {
    for (const pages of [pdf, pptx]) {
      const all = pages.join("");
      for (const piece of [T.FEES_INTRO, ...T.TERMS, "Corporate Tax Services", "10,000", "1,000", "21,000", "100% advance"]) expect(all).toContain(squash(piece));
    }
    expect(pdf[5]).toContain(squash(T.FOOTER_CENTRE));
  });

  it("prints no CT filing sentence", () => {
    for (const pages of [pdf, pptx]) {
      const all = pages.join("");
      for (const piece of [T.METHODOLOGY_INTRO, ...T.solution(data.taxYear), T.understanding({ client: CLIENT, authority: "", licenceNo: "", activities: "", taxYear: data.taxYear })[2]!, T.TIMELINE_TITLE, "CIT filing"]) {
        expect(all).not.toContain(squash(piece));
      }
    }
  });
});

describe("other proposals' shape", () => {
  it("written assumptions and exclusions get their page, numbered, in both files", async () => {
    const wording = { ...source().wording!, assumptions: `The client's records are final.\n${STANDARD_ASSUMPTION}`, exclusions: "Representing the client in an FTA audit." };
    const built = proposalDocData({ ...source(), wording }, isoDate("2026-12-29"));
    if (!built.ok) throw new Error(built.problems.join(" "));
    expect(built.data.assumptions).toEqual(["The client's records are final.", "Representing the client in an FTA audit."]);
    const plan = servicesPlan(built.data);
    expect(plan.assumptionPages).toHaveLength(1);
    const [pdfBytes, pptxBytes] = await Promise.all([buildProposalPdf(built.data), buildProposalPptx(built.data)]);
    const [p, x] = await Promise.all([pdfPages(pdfBytes), pptxSlides(pptxBytes)]);
    for (const pages of [p, x]) {
      expect(pages).toHaveLength(plan.pages.last);
      const page = pages[plan.pages.fees - 2] ?? "";
      expect(page).toContain(squash(T.ASSUMPTIONS_TITLE));
      expect(page).toContain(squash("The client's records are final."));
      expect(page).toContain(squash("Representing the client in an FTA audit."));
      expect(page).not.toContain(squash(STANDARD_ASSUMPTION));
    }
  }, 120_000);

  it("a service with no scope written shows its name, not the app's stand-in sentence", () => {
    const wording = defaultWording(CLIENT, "advance_100", [{ ...SERVICES[0]!, scope_text: null, assumptions_text: null, exclusions_text: null, checklist: [] }]);
    const built = proposalDocData({ ...source(), lines: [source().lines[0]!], wording }, isoDate("2026-12-29"));
    if (!built.ok) throw new Error(built.problems.join(" "));
    expect(built.data.services).toEqual([{ name: "Corporate Tax Registration", scope: ["Corporate Tax Registration"] }]);
  });

  it("a VAT proposal says VAT in its footer and fee table; mixed taxes say Tax", () => {
    const vat = proposalDocData({ ...source(), lines: [{ description: "VAT Registration", line_total_fils: 500_000, service: { code: "VAT-2.1", name: "VAT Registration", tax: "VAT" } }] }, isoDate("2026-12-29"));
    if (!vat.ok) throw new Error(vat.problems.join(" "));
    expect(servicesPlan(vat.data)).toMatchObject({ footer: "Proposal for VAT Related Services", feeHeaders: ["VAT Services", "Proposed Fee (AED)", "Payment Terms"] });
    const mixed = proposalDocData(
      { ...source(), lines: [...source().lines, { description: "VAT Registration", line_total_fils: 500_000, service: { code: "VAT-2.1", name: "VAT Registration", tax: "VAT" } }] },
      isoDate("2026-12-29"),
    );
    if (!mixed.ok) throw new Error(mixed.problems.join(" "));
    expect(servicesPlan(mixed.data)).toMatchObject({ footer: "Proposal for Tax Related Services", feeHeaders: ["Tax Services", "Proposed Fee (AED)", "Payment Terms"] });
  });

  it("more than 3 fee lines put the table on its own page; up to 8 fit", () => {
    const line = (n: number) => ({ description: `Service ${n}`, line_total_fils: 100_000, service: { code: `VAT-2.${n}`, name: `Service ${n}`, tax: "VAT" } });
    const five = proposalDocData({ ...source(), lines: [1, 2, 3, 4, 5].map(line) }, isoDate("2026-12-29"));
    if (!five.ok) throw new Error(five.problems.join(" "));
    expect(servicesPlan(five.data).tableOnOwnPage).toBe(true);
    const nine = proposalDocData({ ...source(), lines: [1, 2, 3, 4, 5, 6, 7, 8, 9].map(line) }, isoDate("2026-12-29"));
    expect(nine.ok ? [] : nine.problems).toEqual(["The fees page has room for 8 fee lines; this proposal has 9."]);
  });

  it("a long scope continues on the next page under the same service name", () => {
    const long = Array.from({ length: 30 }, (_, i) => `Step ${i + 1}: reviewing the documents and information provided by the client for this service.`).join("\n");
    const built = proposalDocData({ ...source(), wording: { scope: { "CT-1.1": long }, assumptions: "", exclusions: "" } }, isoDate("2026-12-29"));
    if (!built.ok) throw new Error(built.problems.join(" "));
    const pages = servicesPlan(built.data).scopePages.filter((p) => p.title === "Corporate Tax Registration");
    expect(pages.length).toBeGreaterThan(1);
    expect(pages.flatMap((p) => p.items)).toHaveLength(30);
  });
});

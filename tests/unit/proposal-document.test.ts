/**
 * The approved CT filing proposal (proposal-template/): both files made from the ABC LLC
 * sample have 14 pages, and every sentence of FinApt's standard wording
 * (reference/original-wording-ABC-LLC.md) is in them unchanged, capitals included.
 *
 * Only the two differences DESIGN.md records are allowed:
 *   1. the headings below may differ from the wording file in their capitals only;
 *   2. the contents page has no "Section | Section Description | Page" row.
 * Nothing may be added either: after taking out the wording, the footer and the numbers,
 * nothing is left on a page.
 *
 * Set PROPOSAL_CHECK_DIR to also write the two files there, to compare them with
 * reference/approved-design-ABC-LLC.pdf and .pptx by eye.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import JSZip from "jszip";
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { buildProposalPdf } from "@/lib/proposals/document/build-pdf";
import { buildProposalPptx } from "@/lib/proposals/document/build-pptx";
import { DEFAULT_TIMELINE, proposalDocData, proposalFileBase, type ProposalDocData, type ProposalDocSource } from "@/lib/proposals/document/data";
import { FOOTER_CENTRE, FOOTER_LEFT } from "@/lib/proposals/document/wording";
import type { IsoDate } from "@/lib/tax-rules/dates";

const WORDING = readFileSync(path.join(process.cwd(), "proposal-template", "reference", "original-wording-ABC-LLC.md"), "utf8");

/** The approved design's headings (build-reference.js), by the wording file's capitals. */
const APPROVED_HEADINGS = new Map([
  ["YOUR REQUIREMENTS", "Your Requirements"],
  ["OUR UNDERSTANDING OF THE ENGAGEMENT", "Our understanding of the engagement"],
  ["OUR PROPOSED SOLUTION", "Our proposed solution"],
  ["PROPOSED METHODOLOGY", "Proposed Methodology"],
  ["COMPLETION & FILING", "Completion & Filing"],
  ["ASSUMPTIONS AND LIMITATIONS", "Assumptions and Limitations"],
  ["PROJECT TIMELINE", "Project Timeline"],
  ["PROFESSIONAL FEES", "Professional Fees"],
]);
/** The one row of the wording file the approved contents page leaves out. */
const CONTENTS_HEADER = ["Section", "Section Description", "Page"];

/** The wording file, slide by slide: each line, and each table cell, is one piece of wording. */
function wordingBySlide(): Map<number, string[]> {
  const slides = new Map<number, string[]>();
  let current = 0;
  for (const raw of WORDING.split(/\r?\n/)) {
    const slide = /^<!-- Slide number: (\d+) -->$/.exec(raw.trim());
    if (slide) {
      current = Number(slide[1]);
      slides.set(current, []);
      continue;
    }
    const line = raw.trim().replace(/^# /, "");
    if (!line || /^\d+$/.test(line)) continue; // blank, or the page number
    const pieces = slides.get(current);
    if (!pieces) continue;
    if (line.startsWith("|")) {
      const cells = line.slice(1, -1).split("|").map((c) => c.trim());
      if (cells.every((c) => /^-+$/.test(c))) continue; // the table's | --- | line
      if (cells.join("|") === CONTENTS_HEADER.join("|")) continue; // approved difference 2
      pieces.push(...cells.filter(Boolean));
    } else {
      pieces.push(line);
    }
  }
  return slides;
}

/** The signatory in the wording file: the two lines after "Yours faithfully" (not written in this repo's code). */
function signatoryFromWording(): { name: string; title: string } {
  const lines = WORDING.split(/\r?\n/).map((l) => l.trim());
  const at = lines.indexOf("Yours faithfully");
  const [name, title] = lines.slice(at + 1).filter(Boolean);
  if (at < 0 || !name || !title) throw new Error("No signatory in the wording file");
  return { name, title };
}

/** ABC LLC as a proposal record would hold it: the approved sample's values. */
function sampleSource(): ProposalDocSource {
  const signatory = signatoryFromWording();
  return {
    ref_no: "FA-TAX-2026-0082",
    payment_term: "advance_100",
    vat_rate_bp: 500,
    vat_fils: 15_000,
    total_fils: 315_000,
    letter_ref: null,
    letter_date: "2026-12-24",
    licence_authority: "Dubai Development Authority",
    licence_no: null,
    business_activities: "Software Consultancy, Customer Service, Developer, Solution Provider and Support Service Provider.",
    tax_year: null,
    payment_terms_text: null,
    timeline: null,
    signatory_name: null,
    signatory_title: null,
    client: { legal_name: "ABC LLC", trade_license_no: "XXXXX", financial_year_end_month: 12, financial_year_end_day: 31 },
    lines: [{ description: "CIT Filing of ABC LLC for TY 2026", line_total_fils: 300_000, service: { code: "CT-1.4" } }],
    signatoryDefaults: signatory,
  };
}

/** Whitespace out: lines break in different places in the two files, words don't. */
const squash = (s: string) => s.replace(/\s+/g, "");

async function pdfPages(bytes: Uint8Array): Promise<{ text: string; width: number; height: number }[]> {
  const g = globalThis as { pdfjsWorker?: unknown };
  g.pdfjsWorker ??= await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
  const lib = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await lib.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, useSystemFonts: false, verbosity: 0, disableFontFace: true }).promise;
  try {
    const pages = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      const text = content.items.map((it) => ("str" in it ? it.str : "")).join("");
      const [, , width = 0, height = 0] = page.view;
      pages.push({ text: squash(text), width, height });
    }
    return pages;
  } finally {
    await doc.destroy();
  }
}

const XML_ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
async function pptxSlides(bytes: Buffer): Promise<string[]> {
  const zip = await JSZip.loadAsync(bytes);
  const names = Object.keys(zip.files)
    .map((n) => /^ppt\/slides\/slide(\d+)\.xml$/.exec(n))
    .filter((m): m is RegExpExecArray => m !== null)
    .sort((a, b) => Number(a[1]) - Number(b[1]));
  return Promise.all(
    names.map(async (m) => {
      const xml = await zip.file(m[0])!.async("string");
      const text = [...xml.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((t) => (t[1] ?? "").replace(/&(\w+);/g, (e, k: string) => XML_ENTITIES[k] ?? e)).join("");
      return squash(text);
    }),
  );
}

/** What is left on a page after taking out its wording and the given extras (longest first). */
function leftover(page: string, pieces: string[], extras: string[]): string {
  let rest = page;
  for (const piece of [...pieces, ...extras].map(squash).sort((a, b) => b.length - a.length)) rest = rest.split(piece).join("");
  return rest;
}

const EXPECTED = wordingBySlide();
/** Each piece as it must appear: the wording file's, or for an approved heading the design's capitals. */
const expectedPieces = (slide: number) =>
  (EXPECTED.get(slide) ?? []).map((piece) => {
    const heading = APPROVED_HEADINGS.get(piece);
    if (heading && heading.toLowerCase() !== piece.toLowerCase()) throw new Error(`${heading} isn't ${piece} in other capitals`);
    return heading ?? piece;
  });

let data: ProposalDocData;
let pdf: Buffer;
let pptx: Buffer;

beforeAll(async () => {
  const built = proposalDocData(sampleSource(), "2026-12-29" as IsoDate);
  if (!built.ok) throw new Error(built.problems.join(" "));
  data = built.data;
  [pdf, pptx] = await Promise.all([buildProposalPdf(data), buildProposalPptx(data)]);
  const dir = process.env.PROPOSAL_CHECK_DIR;
  if (dir) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, `${proposalFileBase(data.clientName)}.pdf`), pdf);
    writeFileSync(path.join(dir, `${proposalFileBase(data.clientName)}.pptx`), pptx);
  }
}, 120_000);

describe("the CT filing proposal from the ABC LLC sample", () => {
  it("the sample record gives the approved sample's values", () => {
    expect(data).toEqual({
      kind: "ct_filing",
      taxLabel: "Corporate Tax",
      services: [],
      assumptions: [],
      clientName: "ABC LLC",
      referenceNo: "FinApt/Tax/2612/0082",
      letterDate: "Dec 24, 2026",
      coverMonth: "December 2026",
      licenceAuthority: "Dubai Development Authority",
      licenceNo: "XXXXX",
      businessActivities: "Software Consultancy, Customer Service, Developer, Solution Provider and Support Service Provider",
      taxYear: "2026",
      fees: { lines: [{ service: "CIT Filing of ABC LLC for TY 2026", amount: "3,000" }], vatRate: "5%", vatAmount: "150", totalAmount: "3,150", paymentTerms: "100% advance" },
      timeline: DEFAULT_TIMELINE,
      signatory: signatoryFromWording(),
    });
  });

  it("the wording file has the 14 slides this test reads", () => {
    expect([...EXPECTED.keys()]).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
    expect([...APPROVED_HEADINGS.keys()].every((h) => [...EXPECTED.values()].some((pieces) => pieces.includes(h)))).toBe(true);
  });

  describe("PDF", () => {
    let pages: Awaited<ReturnType<typeof pdfPages>>;
    beforeAll(async () => {
      pages = await pdfPages(pdf);
    });

    it("has 14 pages of 960 × 540 pt", () => {
      expect(pages).toHaveLength(14);
      for (const p of pages) expect([Math.round(p.width), Math.round(p.height)]).toEqual([960, 540]);
    });

    it("has every sentence of the wording file on its page, unchanged", () => {
      for (let slide = 1; slide <= 14; slide++) {
        for (const piece of expectedPieces(slide)) expect(pages[slide - 1]!.text, `page ${slide}`).toContain(squash(piece));
      }
    });

    it("keeps the contents page: every section and Annexures line with its page number, and no header row", () => {
      const contents = pages[3]!.text;
      for (const [n, t, p] of [["1", "Your Requirements", "5"], ["2", "Proposed Methodology", "7"], ["3", "Project Timeline", "10"], ["4", "Professional Fees", "12"], ["5", "Our Team", "15"], ["6", "Annexures", "22"]]) {
        expect(contents).toContain(squash(`${n}${t}${p}`));
      }
      for (const [t, p] of [["Annexures 1: Direct Tax Credentials", "23"], ["Annexures 2: About FinApt", "25"], ["Annexures 3: Our Services", "29"], ["Annexures 4: Terms and Conditions", "37"]]) {
        expect(contents).toContain(squash(`${t}${p}`));
      }
      expect(contents).not.toContain("SectionDescription");
    });

    it("adds no other text (only the footer, bullets and numbers)", () => {
      for (let slide = 1; slide <= 14; slide++) {
        expect(leftover(pages[slide - 1]!.text, expectedPieces(slide), [FOOTER_LEFT, FOOTER_CENTRE]), `page ${slide}`).toMatch(/^[•\d.]*$/);
      }
    });
  });

  describe("PowerPoint", () => {
    let slides: string[];
    beforeAll(async () => {
      slides = await pptxSlides(pptx);
    });

    it("has 14 slides", () => {
      expect(slides).toHaveLength(14);
    });

    it("has every sentence of the wording file on its slide, unchanged", () => {
      for (let slide = 1; slide <= 14; slide++) {
        for (const piece of expectedPieces(slide)) expect(slides[slide - 1], `slide ${slide}`).toContain(squash(piece));
      }
    });

    it("keeps the contents slide without a header row", () => {
      expect(slides[3]).not.toContain("SectionDescription");
    });

    it("adds no other text (only section and step numbers)", () => {
      for (let slide = 1; slide <= 14; slide++) {
        expect(leftover(slides[slide - 1]!, expectedPieces(slide), []), `slide ${slide}`).toMatch(/^\d*$/);
      }
    });
  });
});

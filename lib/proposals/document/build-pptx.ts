import "server-only";
import PptxGenJS from "pptxgenjs";
import { imageData, type ImageName } from "./assets";
import type { ProposalDocData } from "./data";
import { BOT, C, CW, FONT, L, R, TOP, W } from "./layout";
import { ASSUMPTION_COL, SCOPE_CARD, servicesPlan } from "./services-plan";
import * as T from "./wording";

/**
 * The CT filing proposal as a PowerPoint file. A port of
 * proposal-template/reference/build-reference.js: every x / y / w / h, font size and colour
 * is the reference's, in the same order. Differences, as agreed:
 *   - colours are the hex values of the reference's theme (no applyTheme / SchemeColor);
 *   - images are read from proposal-template/ and passed as base64 data;
 *   - the 7 icons are PNGs rendered once (no sharp or react-icons when it runs);
 *   - the ABC LLC values come from ProposalDocData, the wording from ./wording.
 * A proposal other than CT return filing (d.kind "services") keeps the cover, letter, contents,
 * dividers, fees and terms, with its own service pages (services-plan.ts) in place of the CT
 * filing pages.
 */
export async function buildProposalPptx(d: ProposalDocData): Promise<Buffer> {
  const plan = d.kind === "services" ? servicesPlan(d) : null;
  const pres = new PptxGenJS();
  // build-reference.js uses pres.shapes; pptxgenjs has it on the presentation, but its types
  // list it only under the PptxGenJS namespace
  const shapes = (pres as PptxGenJS & { shapes: typeof PptxGenJS.shapes }).shapes;
  pres.layout = "LAYOUT_WIDE"; // 13.333 x 7.5
  pres.theme = { headFontFace: FONT, bodyFontFace: FONT };
  pres.title = T.documentTitle(d.clientName);
  pres.company = "FinApt Group";

  const footer: PptxGenJS.SlideMasterProps["objects"] = [
    { text: { text: T.FOOTER_LEFT, options: { x: L, y: 6.95, w: 4, h: 0.3, fontSize: 9, color: C.accent4, margin: 0, valign: "middle" } } },
    { text: { text: plan ? plan.footer : T.FOOTER_CENTRE, options: { x: (W - 4) / 2, y: 6.95, w: 4, h: 0.3, fontSize: 9, color: C.accent4, align: "center", margin: 0, valign: "middle" } } },
  ];
  const slideNumber: PptxGenJS.SlideNumberProps = { x: R - 0.5, y: 6.95, w: 0.5, h: 0.3, margin: 0, valign: "middle", fontSize: 9, color: C.accent4, align: "right" };

  // ---------- layouts ----------
  pres.defineSlideMaster({
    title: "COVER",
    background: { data: imageData("bgCover") },
    objects: [{ image: { data: imageData("wordmark"), x: L, y: 0.6, w: 2.7, h: 0.705 } }],
  });
  pres.defineSlideMaster({
    title: "DIVIDER",
    background: { data: imageData("bgCover") },
    objects: [
      { image: { data: imageData("wordmark"), x: R - 2.1, y: 0.6, w: 2.1, h: 0.548 } },
      { placeholder: { options: { name: "num", type: "body", x: L, y: 2.0, w: 4, h: 1.6, fontSize: 96, bold: false, color: C.accent3, margin: 0, align: "left" }, text: "01" } },
      { placeholder: { options: { name: "title", type: "title", x: L, y: 3.6, w: 10, h: 1.2, fontSize: 54, bold: false, color: C.background1, margin: 0, valign: "top", align: "left" }, text: "Section" } },
    ],
  });
  pres.defineSlideMaster({
    title: "CONTENT",
    background: { data: imageData("bgLight") },
    margin: [0.5, 0.6, 0.6, 0.6],
    objects: [
      { image: { data: imageData("logoF"), x: R - 0.38, y: 0.55, w: 0.38, h: 0.711 } },
      ...(footer ?? []),
      { placeholder: { options: { name: "title", type: "title", x: L, y: 0.53, w: 10.5, h: 0.75, fontSize: 36, bold: false, color: C.text2, margin: 0, valign: "middle", align: "left" }, text: "Title" } },
    ],
    slideNumber,
  });
  pres.defineSlideMaster({
    title: "LETTER",
    background: { data: imageData("bgLight") },
    objects: [{ image: { data: imageData("logoF"), x: R - 0.38, y: 0.55, w: 0.38, h: 0.711 } }, ...(footer ?? [])],
    slideNumber,
  });

  const ic = (name: ImageName) => imageData(name);
  const finish = async () => (await pres.write({ outputType: "nodebuffer" })) as Buffer;

  // ---------- 1. cover ----------
  pres.addSection({ title: "Cover" });
  let s = pres.addSlide({ masterName: "COVER", sectionTitle: "Cover" });
  s.addText(T.COVER_TITLE, { x: L, y: 2.6, w: 7.6, h: 1.8, fontSize: 52, bold: false, color: C.background1, margin: 0, valign: "top", isTextBox: true });
  s.addShape(shapes.ROUNDED_RECTANGLE, { x: L, y: 5.45, w: 6.4, h: 1.15, fill: { color: "FFFFFF", transparency: 86 }, line: { color: "FFFFFF", transparency: 60, width: 0.75 }, rectRadius: 0.12, objectName: "cover-card" });
  s.addText(
    [
      { text: T.SUBMITTED_TO, options: { fontSize: 20, color: C.accent3 } },
      { text: d.clientName, options: { fontSize: 20, bold: true, color: C.background1 } },
    ],
    { x: L + 0.3, y: 5.45, w: 3.5, h: 1.15, margin: 0, valign: "middle", isTextBox: true },
  );
  s.addText([{ text: d.coverMonth, options: { fontSize: 20, color: C.background1 } }], { x: L + 3.9, y: 5.45, w: 2.3, h: 1.15, margin: 0, valign: "middle", isTextBox: true });

  // ---------- 2-3. cover letter ----------
  pres.addSection({ title: "Cover letter" });
  s = pres.addSlide({ masterName: "LETTER", sectionTitle: "Cover letter" });
  s.addText(
    [
      { text: d.referenceNo, options: { breakLine: true } },
      { text: T.THE_MANAGEMENT, options: { bold: true, breakLine: true } },
      { text: T.addressee(d.clientName) },
    ],
    { x: L, y: 0.55, w: 6, h: 0.85, fontSize: 12, color: C.text1, margin: 0, valign: "top", isTextBox: true },
  );
  s.addText(d.letterDate, { x: 11.6 - 2.9, y: 0.55, w: 2.9, h: 0.3, fontSize: 12, color: C.text1, align: "right", margin: 0, isTextBox: true });
  s.addText(
    [
      { text: T.SUBJECT_LABEL, options: { bold: true, color: C.accent1 } },
      { text: T.SUBJECT, options: { bold: true, color: C.text2 } },
    ],
    { x: L, y: TOP, w: 11.6 - L, h: 0.45, fontSize: 14, margin: 0, valign: "middle", isTextBox: true },
  );
  const [p1, p2, p3] = plan ? plan.letter : T.letterParagraphs(d.clientName);
  s.addText(
    [
      { text: T.DEAR, options: { breakLine: true } },
      { text: p1, options: { breakLine: true } },
      { text: p2, options: { breakLine: true } },
      { text: p3 },
    ],
    { x: L, y: TOP + 0.65, w: 11.6 - L, h: BOT - TOP - 0.65, fontSize: 12, color: C.text1, margin: 0, valign: "top", paraSpaceAfter: 9, lineSpacingMultiple: 1.08, isTextBox: true },
  );

  s = pres.addSlide({ masterName: "LETTER", sectionTitle: "Cover letter" });
  s.addText(
    [
      { text: T.CLOSING[0], options: { breakLine: true } },
      { text: T.CLOSING[1], options: { breakLine: true } },
      { text: T.CLOSING[2] },
    ],
    { x: L, y: TOP, w: 11.6 - L, h: 1.4, fontSize: 13, color: C.text1, margin: 0, valign: "top", paraSpaceAfter: 12, isTextBox: true },
  );
  s.addText(
    [
      { text: d.signatory.name, options: { bold: true, color: C.text2, breakLine: true } },
      { text: d.signatory.title },
    ],
    { x: L, y: TOP + 1.5, w: 6, h: 0.6, fontSize: 13, color: C.text1, margin: 0, valign: "top", isTextBox: true },
  );
  s.addText(
    [
      { text: T.CONFIRM, options: { breakLine: true } },
      { text: T.addressee(d.clientName), options: { bold: true, color: C.text2, breakLine: true } },
      { text: T.AUTHORIZED_SIGNATORY, options: { bold: true, color: C.text2 } },
    ],
    { x: L, y: TOP + 3.0, w: 6, h: 1.0, fontSize: 13, color: C.text1, margin: 0, valign: "top", paraSpaceAfter: 4, isTextBox: true },
  );

  // ---------- 4. contents ----------
  pres.addSection({ title: "Contents" });
  s = pres.addSlide({ masterName: "LETTER", sectionTitle: "Contents" });
  s.addImage({ data: imageData("bgPanel"), x: 0, y: 0, w: 4.4, h: 7.5, objectName: "contents-panel" });
  s.addImage({ data: imageData("wordmark"), x: L, y: 0.6, w: 2.0, h: 0.522 });
  s.addText(T.CONTENTS_TITLE, { x: L, y: 1.6, w: 3.3, h: 1.4, fontSize: 34, bold: false, color: C.background1, margin: 0, isTextBox: true });
  let y = 1.68;
  (plan ? plan.contents.rows : T.CONTENTS).forEach(([n, t, p]) => {
    s.addShape(shapes.OVAL, { x: 5.15, y: y + 0.06, w: 0.42, h: 0.42, fill: { color: C.accent5 }, line: { color: C.accent5 }, objectName: "toc-dot-" + n });
    s.addText(n, { x: 5.15, y: y + 0.06, w: 0.42, h: 0.42, fontSize: 14, bold: true, color: C.accent1, align: "center", valign: "middle", margin: 0, isTextBox: true });
    s.addText(t, { x: 5.85, y, w: 5.2, h: 0.54, fontSize: 17, bold: true, color: C.text2, valign: "middle", margin: 0, isTextBox: true });
    s.addText(p, { x: R - 0.8, y, w: 0.8, h: 0.54, fontSize: 15, color: C.accent4, align: "right", valign: "middle", margin: 0, isTextBox: true });
    s.addShape(shapes.LINE, { x: 5.15, y: y + 0.57, w: R - 5.15, h: 0, line: { color: C.accent5, width: 0.75 }, objectName: "toc-rule-" + n });
    y += 0.58;
  });
  (plan ? plan.contents.annexures : T.CONTENTS_ANNEXURES).forEach(([t, p]) => {
    s.addText(t, { x: 5.85, y: y + 0.08, w: 5.2, h: 0.34, fontSize: 13, color: C.text1, valign: "middle", margin: 0, isTextBox: true });
    s.addText(p, { x: R - 0.8, y: y + 0.08, w: 0.8, h: 0.34, fontSize: 13, color: C.accent4, align: "right", valign: "middle", margin: 0, isTextBox: true });
    y += 0.34;
  });

  const divider = (num: string, title: string, sec: string) => {
    pres.addSection({ title: sec });
    const dv = pres.addSlide({ masterName: "DIVIDER", sectionTitle: sec });
    dv.addText(num, { placeholder: "num" });
    dv.addText(title, { placeholder: "title" });
  };

  /** The fees page(s) and the terms, after their divider (both kinds of proposal). */
  function feesAndTerms(num: string, headers: readonly [string, string, string], ownPage: boolean) {
    divider(num, T.DIVIDERS.fees[1], "Professional Fees");
    s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Professional Fees" });
    s.addText(T.FEES_TITLE, { placeholder: "title" });
    s.addText(T.FEES_INTRO, { x: L, y: TOP, w: CW, h: 1.7, fontSize: 13, color: C.text1, margin: 0, valign: "top", isTextBox: true });
    if (ownPage) {
      // more lines than fit under the paragraph: the table on the next page, at the top
      s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Professional Fees" });
      s.addText(T.FEES_TITLE, { placeholder: "title" });
    }
    const hdr = (t: string, al?: "right"): PptxGenJS.TableCell => ({ text: t, options: { bold: true, color: C.background1, fill: { color: C.accent1 }, align: al ?? "left" } });
    const { lines, vatRate, vatAmount, totalAmount, paymentTerms } = d.fees;
    const rows: PptxGenJS.TableRow[] = [
      [hdr(headers[0]), hdr(headers[1], "right"), hdr(headers[2])],
      ...lines.map((l, i): PptxGenJS.TableRow =>
        i === 0
          ? [{ text: l.service }, { text: l.amount, options: { align: "right" } }, { text: paymentTerms, options: { rowspan: lines.length + 2, valign: "middle" } }]
          : [{ text: l.service }, { text: l.amount, options: { align: "right" } }],
      ),
      [{ text: T.vatRow(vatRate) }, { text: vatAmount, options: { align: "right" } }],
      [
        { text: T.totalRow(vatRate), options: { bold: true, fill: { color: C.accent5 } } },
        { text: totalAmount, options: { bold: true, align: "right", fill: { color: C.accent5 } } },
      ],
    ];
    s.addTable(rows, { x: L, y: ownPage ? TOP : TOP + 2.0, w: CW, colW: [CW / 2, CW / 4, CW / 4], rowH: 0.5, fontSize: 14, color: C.text1, fill: { color: "FFFFFF" }, valign: "middle", border: { type: "solid", pt: 0.75, color: C.accent5 }, margin: [0, 0.15, 0, 0.15] });

    s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Professional Fees" });
    s.addText(T.FEES_TITLE, { placeholder: "title" });
    const tcol = (items: readonly string[], x0: number, start: number) =>
      s.addText(
        items.map((t, i) => ({ text: t, options: { bullet: { type: "number" as const, numberStartAt: start }, breakLine: i < items.length - 1 } })),
        { x: x0, y: TOP, w: (CW - 0.5) / 2, h: BOT - TOP, fontSize: 12, color: C.text1, margin: 0, valign: "top", paraSpaceAfter: 9, isTextBox: true },
      );
    tcol(T.TERMS.slice(0, 4), L, 1);
    tcol(T.TERMS.slice(4), L + (CW - 0.5) / 2 + 0.5, 5);
  }

  // ---------- 5-6. requirements ----------
  divider(T.DIVIDERS.requirements[0], T.DIVIDERS.requirements[1], "Your Requirements");
  s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Your Requirements" });
  s.addText(T.REQUIREMENTS_TITLE, { placeholder: "title" });
  const card = (x: number, w: number, iconData: string, head: string, items: readonly string[], h = BOT - TOP) => {
    s.addShape(shapes.ROUNDED_RECTANGLE, { x, y: TOP, w, h, fill: { color: "FFFFFF", transparency: 30 }, line: { color: "FFFFFF", transparency: 100 }, rectRadius: 0.16, objectName: "card-" + head });
    s.addShape(shapes.OVAL, { x: x + 0.35, y: TOP + 0.35, w: 0.6, h: 0.6, fill: { color: C.accent5 }, line: { color: C.accent5 }, objectName: "icon-bg-" + head });
    s.addImage({ data: iconData, x: x + 0.5, y: TOP + 0.5, w: 0.3, h: 0.3 });
    s.addText(head, { x: x + 1.15, y: TOP + 0.3, w: w - 1.5, h: 0.7, fontSize: 18, bold: true, color: C.text2, valign: "middle", margin: 0, isTextBox: true });
    s.addText(
      items.map((t, i) => ({ text: t, options: { bullet: { indent: 16 }, breakLine: i < items.length - 1 } })),
      { x: x + 0.35, y: TOP + 1.25, w: w - 0.7, h: h - 1.55, fontSize: 14, color: C.text1, margin: 0, valign: "top", paraSpaceAfter: 10, isTextBox: true },
    );
  };
  const understanding = T.understanding({ client: d.clientName, authority: d.licenceAuthority, licenceNo: d.licenceNo, activities: d.businessActivities, taxYear: d.taxYear });
  if (plan) {
    // other services: the client sentences (not the CT filing one), and the services asked for
    card(L, (CW - 0.3) / 2, ic("building"), T.UNDERSTANDING_HEAD, understanding.slice(0, 2));
    card(L + (CW - 0.3) / 2 + 0.3, (CW - 0.3) / 2, ic("check"), T.SOLUTION_HEAD, d.services.map((x) => x.name));

    divider(T.SERVICES_DIVIDERS.scope[0], T.SERVICES_DIVIDERS.scope[1], "Scope of Work");
    for (const page of plan.scopePages) {
      s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Scope of Work" });
      s.addText(page.title, { placeholder: "title", fontSize: page.titleSize });
      card(SCOPE_CARD.x, SCOPE_CARD.w, ic("file"), T.SCOPE_OF_WORK, page.items, SCOPE_CARD.h);
    }
    for (const page of plan.assumptionPages) {
      s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Scope of Work" });
      s.addText(T.ASSUMPTIONS_TITLE, { placeholder: "title" });
      const column = (items: string[], x0: number, start: number) =>
        s.addText(
          items.map((t, i) => ({ text: t, options: { bullet: { type: "number" as const, numberStartAt: start }, breakLine: i < items.length - 1 } })),
          { x: x0, y: TOP, w: ASSUMPTION_COL.w, h: ASSUMPTION_COL.h, fontSize: ASSUMPTION_COL.size, color: C.text1, margin: 0, valign: "top", paraSpaceAfter: ASSUMPTION_COL.spaceAfter, isTextBox: true },
        );
      column(page.left, L, page.start);
      if (page.right.length) column(page.right, L + ASSUMPTION_COL.w + 0.5, page.start + page.left.length);
    }
    feesAndTerms(T.SERVICES_DIVIDERS.fees[0], plan.feeHeaders, plan.tableOnOwnPage);
    return finish();
  }
  card(L, (CW - 0.3) / 2, ic("building"), T.UNDERSTANDING_HEAD, understanding);
  card(L + (CW - 0.3) / 2 + 0.3, (CW - 0.3) / 2, ic("check"), T.SOLUTION_HEAD, T.solution(d.taxYear));

  // ---------- 7-9. methodology ----------
  divider(T.DIVIDERS.methodology[0], T.DIVIDERS.methodology[1], "Proposed Methodology");
  s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Proposed Methodology" });
  s.addText(T.METHODOLOGY_TITLE, { placeholder: "title" });
  s.addText(T.METHODOLOGY_INTRO, { x: L, y: TOP, w: CW, h: 0.55, fontSize: 12.5, color: C.text1, margin: 0, valign: "top", isTextBox: true });
  s.addText(T.KEY_ACTIVITIES, { x: L, y: TOP + 0.7, w: 6, h: 0.3, fontSize: 12.5, color: C.text1, margin: 0, isTextBox: true });
  s.addText(T.SCOPE_OF_WORK, { x: L, y: TOP + 1.0, w: 4, h: 0.3, fontSize: 13, bold: true, color: C.accent1, margin: 0, isTextBox: true });
  const sg = 0.2;
  const sw = (CW - 4 * sg) / 5;
  T.STEPS.forEach((t, i) => {
    const x = L + i * (sw + sg);
    s.addShape(shapes.ROUNDED_RECTANGLE, { x, y: TOP + 1.35, w: sw, h: 1.8, fill: { color: i === 3 ? C.accent1 : "FFFFFF" }, line: { color: i === 3 ? C.accent1 : "FFFFFF", width: 0.75 }, rectRadius: 0.14, objectName: "step-" + (i + 1) });
    s.addText(String(i + 1).padStart(2, "0"), { x: x + 0.2, y: TOP + 1.5, w: 1, h: 0.42, fontSize: 22, bold: true, color: i === 3 ? C.background1 : C.accent1, margin: 0, isTextBox: true });
    s.addText(t, { x: x + 0.2, y: TOP + 1.95, w: sw - 0.4, h: 1.15, fontSize: 10.5, color: i === 3 ? C.background1 : C.text1, margin: 0, valign: "top", isTextBox: true });
  });
  s.addText(T.KEY_ACTIVITIES, { x: L, y: TOP + 3.4, w: 6, h: 0.3, fontSize: 12.5, color: C.text1, margin: 0, isTextBox: true });
  s.addText(T.DELIVERABLES, { x: L, y: TOP + 3.7, w: 4, h: 0.3, fontSize: 13, bold: true, color: C.accent1, margin: 0, isTextBox: true });
  T.DELIVERABLE_ITEMS.forEach(([im, t], i) => {
    const dw = (CW - 2 * sg) / 3;
    const x = L + i * (dw + sg);
    s.addShape(shapes.ROUNDED_RECTANGLE, { x, y: TOP + 4.05, w: dw, h: BOT - TOP - 4.05, fill: { color: "FFFFFF", transparency: 30 }, line: { color: "FFFFFF", transparency: 100 }, rectRadius: 0.14, objectName: "deliverable-" + (i + 1) });
    s.addShape(shapes.OVAL, { x: x + 0.25, y: TOP + 4.225, w: 0.6, h: 0.6, fill: { color: C.accent5 }, line: { color: C.accent5 }, objectName: "del-icon-bg-" + (i + 1) });
    s.addImage({ data: ic(im), x: x + 0.4, y: TOP + 4.375, w: 0.3, h: 0.3 });
    s.addText(t, { x: x + 1.05, y: TOP + 4.1, w: dw - 1.25, h: 0.85, fontSize: 10.5, color: C.text1, margin: 0, valign: "middle", isTextBox: true });
  });

  s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Proposed Methodology" });
  s.addText(T.ASSUMPTIONS_TITLE, { placeholder: "title" });
  const col = (items: readonly string[], x0: number, start: number) =>
    s.addText(
      items.map((t, i) => ({ text: t, options: { bullet: { type: "number" as const, numberStartAt: start }, breakLine: i < items.length - 1 } })),
      { x: x0, y: TOP, w: (CW - 0.5) / 2, h: BOT - TOP, fontSize: 13, color: C.text1, margin: 0, valign: "top", paraSpaceAfter: 11, isTextBox: true },
    );
  col(T.ASSUMPTIONS.slice(0, 4), L, 1);
  col(T.ASSUMPTIONS.slice(4), L + (CW - 0.5) / 2 + 0.5, 5);

  // ---------- 10-11. timeline ----------
  divider(T.DIVIDERS.timeline[0], T.DIVIDERS.timeline[1], "Project Timeline");
  s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Project Timeline" });
  s.addText(T.TIMELINE_TITLE, { placeholder: "title" });
  s.addText(T.timelineIntro(d.timeline.days), { x: L, y: TOP, w: CW, h: 0.6, fontSize: 12.5, color: C.text1, margin: 0, valign: "top", isTextBox: true });
  // gantt (in a card, same style and padding as the note card)
  const P = 0.45;
  const gy = TOP + 0.8;
  const gh = 1.9;
  const gx = L + P + 3.05;
  const gw = R - P - gx;
  s.addShape(shapes.ROUNDED_RECTANGLE, { x: L, y: gy, w: CW, h: gh, fill: { color: "FFFFFF", transparency: 30 }, line: { color: "FFFFFF", transparency: 100 }, rectRadius: 0.14, objectName: "gantt-card" });
  s.addText(T.SCHEDULE_HEAD, { x: L + P, y: gy + 0.2, w: 3.0, h: 0.34, fontSize: 12, bold: true, color: C.accent4, valign: "middle", margin: 0, isTextBox: true });
  d.timeline.columns.forEach((t, i) => s.addText(t, { x: gx + (i * gw) / 3, y: gy + 0.2, w: gw / 3, h: 0.34, fontSize: 12, bold: true, color: C.accent4, align: "center", valign: "middle", margin: 0, isTextBox: true }));
  const barColours = [C.accent3, C.accent2, C.accent1];
  d.timeline.rows.forEach(({ label, start, span: len }, r) => {
    const color = barColours[r] ?? C.accent1;
    const yy = gy + 0.62 + r * 0.4;
    s.addShape(shapes.LINE, { x: L + P, y: yy, w: CW - 2 * P, h: 0, line: { color: C.accent3, width: 0.75 }, objectName: "gantt-rule-" + r });
    s.addText(label, { x: L + P, y: yy, w: 2.9, h: 0.4, fontSize: 13, bold: true, color: C.text2, valign: "middle", margin: 0, isTextBox: true });
    s.addShape(shapes.ROUNDED_RECTANGLE, {
      x: gx + (start * gw) / 3 + (start ? 0.08 : 0),
      y: yy + 0.1,
      w: (len * gw) / 3 - (start === 2 ? 0.08 : 0.16) + (start ? 0 : 0.08),
      h: 0.2,
      fill: { color },
      line: { color },
      rectRadius: 0.1,
      objectName: "gantt-bar-" + r,
    });
  });
  // notes
  const ny = gy + gh + 0.2;
  s.addShape(shapes.ROUNDED_RECTANGLE, { x: L, y: ny, w: CW, h: BOT - ny, fill: { color: "FFFFFF", transparency: 30 }, line: { color: "FFFFFF", transparency: 100 }, rectRadius: 0.14, objectName: "timeline-notes" });
  s.addImage({ data: ic("info"), x: L + P, y: ny + 0.23, w: 0.28, h: 0.28 });
  s.addText(T.NOTE_HEAD, { x: L + P + 0.4, y: ny + 0.2, w: 3, h: 0.34, fontSize: 13, bold: true, color: C.text2, margin: 0, valign: "middle", isTextBox: true });
  s.addText(
    T.NOTE_LINES.map(([text, bullet], i) => ({
      text,
      options: bullet
        ? { bullet: { indent: 12 }, indentLevel: 1, breakLine: true }
        : i < T.NOTE_LINES.length - 1
          ? { breakLine: true }
          : {},
    })),
    { x: L + P, y: ny + 0.65, w: CW - 2 * P, h: BOT - ny - 0.8, fontSize: 10, color: C.text1, margin: 0, valign: "top", paraSpaceAfter: 2, isTextBox: true },
  );

  // ---------- 12-14. fees ----------
  feesAndTerms(T.DIVIDERS.fees[0], T.FEE_HEADERS, false);

  return finish();
}

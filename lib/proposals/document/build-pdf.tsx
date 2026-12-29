import "server-only";
import { pathToFileURL } from "node:url";
import { Document, Font, Image as PdfImage, Page, Text, View, renderToBuffer } from "@react-pdf/renderer";
import type { ReactElement, ReactNode } from "react";
import { FONT_FILES, IMAGE_FILES, type ImageName } from "./assets";
import type { ProposalDocData } from "./data";
import { BOT, C, CW, FONT, H, L, PT, R, TOP, W } from "./layout";
import { drawnWidth, measure, naturalWidth, regularFace } from "./metrics";
import { TABLE_CELL_METRICS, layoutTextBox, type Para, type PlacedLine, type Run, type TextBox } from "./text-layout";
import { ASSUMPTION_COL, SCOPE_CARD, SCOPE_LIST, bulletPara, servicesPlan, type ServicesPlan } from "./services-plan";
import * as T from "./wording";

/**
 * The CT filing proposal as a PDF, drawn to match the approved PDF
 * (proposal-template/reference/approved-design-ABC-LLC.pdf): the same 14 pages of 960 × 540 pt,
 * every box where build-reference.js puts it (inches × 72), in the same order, so the same
 * things cover each other. Runs on our server only (react-pdf, Poppins embedded).
 *
 * The approved PDF is LibreOffice's rendering of the PowerPoint, so the measurements of how it
 * places text (text-layout.ts) and its line widths come from that PDF. Known differences:
 *   - bullet dots are Poppins' "•" (LibreOffice drew them with its own OpenSymbol font);
 *   - LibreOffice puts the 30% see-through cards in a transparency group; here the fill itself
 *     is 70% opaque, which looks the same.
 */

const px = (inches: number) => inches * PT;
const rgba = (hex: string, alpha = 1) =>
  `rgba(${parseInt(hex.slice(0, 2), 16)}, ${parseInt(hex.slice(2, 4), 16)}, ${parseInt(hex.slice(4, 6), 16)}, ${alpha})`;

/** Line widths as LibreOffice drew them in the approved PDF (it rounds to 1/100 mm). */
const LW_075 = 0.737; // a 0.75 pt line
const LW_1 = 0.992; // a 1 pt line (pptxgenjs' default outline)
const LW_TABLE = 0.65; // the fee table's borders
/** LibreOffice draws the page number 0.9 pt higher than other text in the same box. */
const SLIDE_NUMBER_LIFT = 0.9;
/** react-pdf puts the first baseline at top + Poppins' ascent (1050/1000), whatever the line height. */
const ASCENT = 1.05;

// ---------- fonts ----------

let registered = false;
function registerFonts() {
  if (registered) return;
  Font.register({
    family: FONT,
    fonts: [
      { src: FONT_FILES.regular, fontWeight: 400 },
      { src: FONT_FILES.bold, fontWeight: 700 },
    ],
  });
  registered = true;
}

// ---------- drawing ----------

/**
 * The slide is 12192000 × 6858000 EMU: exactly 960 × 540 pt (the approved PDF says 960.009,
 * LibreOffice's rounding). Positions keep build-reference.js's inches (W = 13.333).
 */
const PAGE_SIZE: [number, number] = [960, px(H)];

const src = (name: ImageName) => pathToFileURL(IMAGE_FILES[name]).href;

function Img({ name, x, y, w, h }: { name: ImageName; x: number; y: number; w: number; h: number }) {
  // a PDF picture (react-pdf has no alt text; the PDF's text carries the content)
  return <PdfImage src={src(name)} style={{ position: "absolute", left: x, top: y, width: w, height: h, objectFit: "fill" }} />;
}

interface ShapeProps {
  x: number;
  y: number;
  w: number;
  h: number;
  /** corner radius; for an ellipse, half its size */
  r: number;
  fill: string;
  fillAlpha?: number;
  /** the outline, drawn on the edge like PowerPoint (half inside, half outside) */
  line?: { color: string; alpha?: number; width: number };
}

/** A filled shape, then its outline, as two boxes (react-pdf draws a border inside its box). */
function Shape({ x, y, w, h, r, fill, fillAlpha = 1, line }: ShapeProps) {
  const half = line ? line.width / 2 : 0;
  return (
    <>
      <View style={{ position: "absolute", left: x, top: y, width: w, height: h, borderRadius: r, backgroundColor: rgba(fill, fillAlpha) }} />
      {line ? (
        <View
          style={{
            position: "absolute",
            left: x - half,
            top: y - half,
            width: w + line.width,
            height: h + line.width,
            borderRadius: r + half,
            borderWidth: line.width,
            borderStyle: "solid",
            borderColor: rgba(line.color, line.alpha ?? 1),
          }}
        />
      ) : null}
    </>
  );
}

/** A straight line from (x, y), across (w) or down (h). */
function Rule({ x, y, w = 0, h = 0, color, width }: { x: number; y: number; w?: number; h?: number; color: string; width: number }) {
  const style = h === 0 ? { left: x, top: y - width / 2, width: w, height: width } : { left: x - width / 2, top: y, width, height: h };
  return <View style={{ position: "absolute", ...style, backgroundColor: rgba(color) }} />;
}

/**
 * The approved PDF's bullet dot (LibreOffice draws it with its own OpenSymbol font), measured
 * on its 14 pt and 10 pt bullets, as shares of the text size: the dot's diameter, and its centre
 * to the right of the bullet position and above the text's baseline.
 */
const BULLET_DOT = { diameter: 0.259, right: 0.166, above: 0.515 };

/** Poppins' "•", sized and placed so its dot is the approved PDF's dot: font size, left, baseline. */
function bulletGlyph(x: number, baseline: number, size: number): { size: number; left: number; baseline: number } {
  const face = regularFace();
  const { minX, maxX, minY, maxY } = face.glyphForCodePoint(0x2022).bbox;
  const em = face.unitsPerEm;
  const glyphSize = (BULLET_DOT.diameter * size) / ((maxX - minX) / em);
  return {
    size: glyphSize,
    left: x + BULLET_DOT.right * size - ((minX + maxX) / 2 / em) * glyphSize,
    baseline: baseline - BULLET_DOT.above * size + ((minY + maxY) / 2 / em) * glyphSize,
  };
}

/** Text lines already placed by layoutTextBox: each line its own absolutely placed Text. */
function Lines({ lines, lift = 0 }: { lines: PlacedLine[]; lift?: number }) {
  return (
    <>
      {lines.map((line, i) => {
        const top = line.baseline - lift - ASCENT * line.size;
        const base = { position: "absolute" as const, top, fontFamily: FONT, fontSize: line.size, lineHeight: 1 };
        // spread the difference between Poppins' width and LibreOffice's over the letters
        const natural = line.runs.reduce((sum, r) => sum + naturalWidth(r.text, r.bold, line.size), 0);
        const drawn = line.runs.reduce((sum, r) => sum + drawnWidth(r.text, r.bold, line.size), 0);
        const letters = line.runs.reduce((n, r) => n + [...r.text].length, 0);
        const letterSpacing = letters ? (drawn - natural) / letters : 0;
        const dot = line.bullet?.text === "•" ? bulletGlyph(line.bullet.x, line.baseline - lift, line.size) : null;
        return (
          <View key={i}>
            {line.bullet && dot ? (
              <Text style={{ ...base, top: dot.baseline - ASCENT * dot.size, left: dot.left, fontSize: dot.size, width: dot.size * 2, color: `#${line.bullet.color}`, fontWeight: 400 }}>
                {line.bullet.text}
              </Text>
            ) : line.bullet ? (
              <Text style={{ ...base, left: line.bullet.x, width: line.size * 2, color: `#${line.bullet.color}`, fontWeight: 400 }}>{line.bullet.text}</Text>
            ) : null}
            {/* wider than the line, so react-pdf never breaks it again */}
            <Text style={{ ...base, left: line.x, width: line.width + 40, letterSpacing }}>
              {line.runs.map((run, j) => (
                <Text key={j} style={{ color: `#${run.color}`, fontWeight: run.bold ? 700 : 400 }}>
                  {run.text}
                </Text>
              ))}
            </Text>
          </View>
        );
      })}
    </>
  );
}

/** A text box in inches, like pptxgenjs' addText; no valign = middle (pptxgenjs' default anchor). */
interface BoxOpts {
  size: number;
  color?: string;
  bold?: boolean;
  valign?: "top" | "middle";
  align?: "left" | "center" | "right";
  lineSpacing?: number;
  spaceAfter?: number;
}
function box(xIn: number, yIn: number, wIn: number, hIn: number, paras: Para[] | string, o: BoxOpts): TextBox {
  const list: Para[] = typeof paras === "string" ? [{ runs: [{ text: paras }] }] : paras;
  return {
    x: px(xIn),
    y: px(yIn),
    w: px(wIn),
    h: px(hIn),
    size: o.size,
    color: o.color ?? C.text1,
    bold: o.bold,
    valign: o.valign ?? "middle",
    align: o.align,
    lineSpacing: o.lineSpacing,
    paras: list.map((p) => ({ ...p, spaceAfter: p.spaceAfter ?? o.spaceAfter })),
  };
}
function Txt({ b, lift }: { b: TextBox; lift?: number }) {
  return <Lines lines={layoutTextBox(b, measure)} lift={lift} />;
}

const para = (...runs: Run[]): Para => ({ runs });
const bulleted = (text: string): Para => ({ runs: [{ text }], bullet: "•", bulletX: 0, textX: 16 });
const numbered = (text: string, n: number): Para => ({ runs: [{ text }], bullet: `${n}.`, bulletX: 0, textX: 27 });

// ---------- the four layouts (the reference's slide masters) ----------

function Background({ name }: { name: ImageName }) {
  return <Img name={name} x={0} y={0} w={px(W)} h={px(H)} />;
}

function Footer({ centre = T.FOOTER_CENTRE }: { centre?: string }) {
  return (
    <>
      <Txt b={box(L, 6.95, 4, 0.3, T.FOOTER_LEFT, { size: 9, color: C.accent4 })} />
      <Txt b={box((W - 4) / 2, 6.95, 4, 0.3, centre, { size: 9, color: C.accent4, align: "center" })} />
    </>
  );
}
function SlideNumber({ n }: { n: number }) {
  return <Txt b={box(R - 0.5, 6.95, 0.5, 0.3, String(n), { size: 9, color: C.accent4, align: "right" })} lift={SLIDE_NUMBER_LIFT} />;
}
function FLogo() {
  return <Img name="logoF" x={px(R - 0.38)} y={px(0.55)} w={px(0.38)} h={px(0.711)} />;
}

function Slide({ children }: { children: ReactNode }) {
  return (
    <Page size={PAGE_SIZE} style={{ fontFamily: FONT }}>
      {children}
    </Page>
  );
}

function CoverSlide({ children }: { children: ReactNode }) {
  return (
    <Slide>
      <Background name="bgCover" />
      <Img name="wordmark" x={px(L)} y={px(0.6)} w={px(2.7)} h={px(0.705)} />
      {children}
    </Slide>
  );
}

function DividerSlide({ num, title }: { num: string; title: string }) {
  return (
    <Slide>
      <Background name="bgCover" />
      <Img name="wordmark" x={px(R - 2.1)} y={px(0.6)} w={px(2.1)} h={px(0.548)} />
      <Txt b={box(L, 2.0, 4, 1.6, num, { size: 96, color: C.accent3 })} />
      <Txt b={box(L, 3.6, 10, 1.2, title, { size: 54, color: C.background1, valign: "top" })} />
    </Slide>
  );
}

function ContentSlide({ n, title, titleSize = 36, footer, children }: { n: number; title: string; titleSize?: number; footer?: string; children: ReactNode }) {
  return (
    <Slide>
      <Background name="bgLight" />
      <FLogo />
      <Footer centre={footer} />
      <Txt b={box(L, 0.53, 10.5, 0.75, title, { size: titleSize, color: C.text2 })} />
      <SlideNumber n={n} />
      {children}
    </Slide>
  );
}

function LetterSlide({ n, footer, children }: { n: number; footer?: string; children: ReactNode }) {
  return (
    <Slide>
      <Background name="bgLight" />
      <FLogo />
      <Footer centre={footer} />
      <SlideNumber n={n} />
      {children}
    </Slide>
  );
}

// ---------- pieces used on more than one slide ----------

/** A see-through white card (30% transparent, no outline). */
function Card({ x, y, w, h, r }: { x: number; y: number; w: number; h: number; r: number }) {
  return <Shape x={px(x)} y={px(y)} w={px(w)} h={px(h)} r={px(r)} fill="FFFFFF" fillAlpha={0.7} />;
}
/** The pale round behind an icon (1 pt outline in the same colour). */
function IconDot({ x, y, d }: { x: number; y: number; d: number }) {
  return <Shape x={px(x)} y={px(y)} w={px(d)} h={px(d)} r={px(d) / 2} fill={C.accent5} line={{ color: C.accent5, width: LW_1 }} />;
}

// ---------- the fee table ----------

function FeeTable({ d, headers = T.FEE_HEADERS, top = TOP + 2.0 }: { d: ProposalDocData; headers?: readonly [string, string, string]; top?: number }) {
  const x0 = px(L);
  const y0 = px(top);
  const colW = [px(CW / 2), px(CW / 4), px(CW / 4)];
  const colX = [x0, x0 + colW[0]!, x0 + colW[0]! + colW[1]!];
  const pad = px(0.15);
  const size = 14;
  const rowH = px(0.5);

  type Cell = { text: string; bold?: boolean; color?: string; fill: string; align?: "left" | "right" };
  const header: Cell[] = [
    { text: headers[0], bold: true, color: C.background1, fill: C.accent1 },
    { text: headers[1], bold: true, color: C.background1, fill: C.accent1, align: "right" },
    { text: headers[2], bold: true, color: C.background1, fill: C.accent1 },
  ];
  const { lines, vatRate, vatAmount, totalAmount, paymentTerms } = d.fees;
  // rows below the header: the two left cells; the payment terms cell spans them all
  const body: [Cell, Cell][] = [
    ...lines.map((l): [Cell, Cell] => [
      { text: l.service, fill: "FFFFFF" },
      { text: l.amount, fill: "FFFFFF", align: "right" },
    ]),
    [
      { text: T.vatRow(vatRate), fill: "FFFFFF" },
      { text: vatAmount, fill: "FFFFFF", align: "right" },
    ],
    [
      { text: T.totalRow(vatRate), bold: true, fill: C.accent5 },
      { text: totalAmount, bold: true, fill: C.accent5, align: "right" },
    ],
  ];
  const terms: Cell = { text: paymentTerms, fill: "FFFFFF" };

  const cellBox = (cell: Cell, col: number, top: number, h: number): TextBox => ({
    x: colX[col]! + pad,
    y: top,
    w: colW[col]! - 2 * pad,
    h,
    size,
    color: cell.color ?? C.text1,
    bold: cell.bold,
    valign: "middle",
    align: cell.align ?? "left",
    metrics: TABLE_CELL_METRICS,
    paras: [{ runs: [{ text: cell.text }] }],
  });
  const needed = (cell: Cell, col: number) => layoutTextBox(cellBox(cell, col, 0, 0), measure).length * TABLE_CELL_METRICS.pitch * size;

  // a row grows when its text needs more lines, as in PowerPoint; the last row also grows if
  // the payment terms need more height than the rows they span
  const headerH = Math.max(rowH, ...header.map((c, i) => needed(c, i)));
  const bodyH = body.map(([a, b]) => Math.max(rowH, needed(a, 0), needed(b, 1)));
  const shortBy = needed(terms, 2) - bodyH.reduce((s, h) => s + h, 0);
  if (shortBy > 0) bodyH[bodyH.length - 1]! += shortBy;

  const tops: number[] = [];
  let y = y0 + headerH;
  for (const h of bodyH) {
    tops.push(y);
    y += h;
  }
  const bottom = y;
  const right = x0 + colW[0]! + colW[1]! + colW[2]!;
  const half = LW_TABLE / 2;
  const tint = C.accent5;

  return (
    <>
      {/* fills */}
      {header.map((c, i) => (
        <View key={`hf${i}`} style={{ position: "absolute", left: colX[i], top: y0, width: colW[i], height: headerH, backgroundColor: rgba(c.fill) }} />
      ))}
      {body.map((row, r) =>
        row.map((c, i) => (
          <View key={`bf${r}-${i}`} style={{ position: "absolute", left: colX[i], top: tops[r], width: colW[i], height: bodyH[r], backgroundColor: rgba(c.fill) }} />
        )),
      )}
      <View style={{ position: "absolute", left: colX[2], top: y0 + headerH, width: colW[2], height: bottom - y0 - headerH, backgroundColor: rgba(terms.fill) }} />
      {/* borders: outside, between columns, under the header; between body rows only across the two left columns */}
      <Rule x={x0 - half} y={y0} w={right - x0 + LW_TABLE} color={tint} width={LW_TABLE} />
      <Rule x={x0 - half} y={y0 + headerH} w={right - x0 + LW_TABLE} color={tint} width={LW_TABLE} />
      {tops.slice(1).map((t, r) => (
        <Rule key={`hr${r}`} x={x0 - half} y={t} w={colX[2]! - x0 + LW_TABLE} color={tint} width={LW_TABLE} />
      ))}
      <Rule x={x0 - half} y={bottom} w={right - x0 + LW_TABLE} color={tint} width={LW_TABLE} />
      {[x0, colX[1]!, colX[2]!, right].map((cx, i) => (
        <Rule key={`v${i}`} x={cx} y={y0 - half} h={bottom - y0 + LW_TABLE} color={tint} width={LW_TABLE} />
      ))}
      {/* text */}
      {header.map((c, i) => (
        <Lines key={`ht${i}`} lines={layoutTextBox(cellBox(c, i, y0, headerH), measure)} />
      ))}
      {body.map((row, r) => row.map((c, i) => <Lines key={`bt${r}-${i}`} lines={layoutTextBox(cellBox(c, i, tops[r]!, bodyH[r]!), measure)} />))}
      <Lines lines={layoutTextBox(cellBox(terms, 2, y0 + headerH, bottom - y0 - headerH), measure)} />
    </>
  );
}

// ---------- the document ----------

export { measure };

export function ProposalDocument({ d }: { d: ProposalDocData }): ReactElement {
  const plan = d.kind === "services" ? servicesPlan(d) : null;
  const footer = plan?.footer;
  const cardW = (CW - 0.3) / 2;
  const sg = 0.2;
  const sw = (CW - 4 * sg) / 5;
  const dw = (CW - 2 * sg) / 3;
  const colW = (CW - 0.5) / 2;

  // timeline
  const P = 0.45;
  const gy = TOP + 0.8;
  const gh = 1.9;
  const gx = L + P + 3.05;
  const gw = R - P - gx;
  const ny = gy + gh + 0.2;
  const barColours = [C.accent3, C.accent2, C.accent1];

  const requirementCard = (x: number, icon: ImageName, head: string, items: readonly string[]) => (
    <>
      <Shape x={px(x)} y={px(TOP)} w={px(cardW)} h={px(BOT - TOP)} r={px(0.16)} fill="FFFFFF" fillAlpha={0.7} />
      <IconDot x={x + 0.35} y={TOP + 0.35} d={0.6} />
      <Img name={icon} x={px(x + 0.5)} y={px(TOP + 0.5)} w={px(0.3)} h={px(0.3)} />
      <Txt b={box(x + 1.15, TOP + 0.3, cardW - 1.5, 0.7, head, { size: 18, bold: true, color: C.text2 })} />
      <Txt b={box(x + 0.35, TOP + 1.25, cardW - 0.7, BOT - TOP - 1.55, items.map(bulleted), { size: 14, valign: "top", spaceAfter: 10 })} />
    </>
  );

  const numberedColumn = (items: readonly string[], x0: number, start: number, size: number, spaceAfter: number) => (
    <Txt b={box(x0, TOP, colW, BOT - TOP, items.map((t, i) => numbered(t, start + i)), { size, valign: "top", spaceAfter })} />
  );

  const [p1, p2, p3] = plan ? plan.letter : T.letterParagraphs(d.clientName);
  const contents = plan ? plan.contents : { rows: T.CONTENTS, annexures: T.CONTENTS_ANNEXURES };
  const understanding = T.understanding({ client: d.clientName, authority: d.licenceAuthority, licenceNo: d.licenceNo, activities: d.businessActivities, taxYear: d.taxYear });

  return (
    <Document title={T.documentTitle(d.clientName)} author="FinApt Group">
      {/* 1. cover */}
      <CoverSlide>
        <Txt b={box(L, 2.6, 7.6, 1.8, T.COVER_TITLE, { size: 52, color: C.background1, valign: "top" })} />
        <Shape x={px(L)} y={px(5.45)} w={px(6.4)} h={px(1.15)} r={px(0.12)} fill="FFFFFF" fillAlpha={0.14} line={{ color: "FFFFFF", alpha: 0.4, width: LW_075 }} />
        <Txt
          b={box(L + 0.3, 5.45, 3.5, 1.15, [para({ text: T.SUBMITTED_TO, color: C.accent3 }, { text: d.clientName, bold: true, color: C.background1 })], {
            size: 20,
          })}
        />
        <Txt b={box(L + 3.9, 5.45, 2.3, 1.15, d.coverMonth, { size: 20, color: C.background1 })} />
      </CoverSlide>

      {/* 2-3. cover letter */}
      <LetterSlide n={2} footer={footer}>
        <Txt
          b={box(L, 0.55, 6, 0.85, [para({ text: d.referenceNo }), para({ text: T.THE_MANAGEMENT, bold: true }), para({ text: T.addressee(d.clientName) })], {
            size: 12,
            valign: "top",
          })}
        />
        <Txt b={box(11.6 - 2.9, 0.55, 2.9, 0.3, d.letterDate, { size: 12, align: "right" })} />
        <Txt b={box(L, TOP, 11.6 - L, 0.45, [para({ text: T.SUBJECT_LABEL, bold: true, color: C.accent1 }, { text: T.SUBJECT, bold: true, color: C.text2 })], { size: 14 })} />
        <Txt
          b={box(L, TOP + 0.65, 11.6 - L, BOT - TOP - 0.65, [para({ text: T.DEAR }), para({ text: p1 }), para({ text: p2 }), para({ text: p3 })], {
            size: 12,
            valign: "top",
            spaceAfter: 9,
            lineSpacing: 1.08,
          })}
        />
      </LetterSlide>

      <LetterSlide n={3} footer={footer}>
        <Txt b={box(L, TOP, 11.6 - L, 1.4, T.CLOSING.map((t) => para({ text: t })), { size: 13, valign: "top", spaceAfter: 12 })} />
        <Txt b={box(L, TOP + 1.5, 6, 0.6, [para({ text: d.signatory.name, bold: true, color: C.text2 }), para({ text: d.signatory.title })], { size: 13, valign: "top" })} />
        <Txt
          b={box(
            L,
            TOP + 3.0,
            6,
            1.0,
            [para({ text: T.CONFIRM }), para({ text: T.addressee(d.clientName), bold: true, color: C.text2 }), para({ text: T.AUTHORIZED_SIGNATORY, bold: true, color: C.text2 })],
            { size: 13, valign: "top", spaceAfter: 4 },
          )}
        />
      </LetterSlide>

      {/* 4. contents */}
      <LetterSlide n={4} footer={footer}>
        <Img name="bgPanel" x={0} y={0} w={px(4.4)} h={px(7.5)} />
        <Img name="wordmark" x={px(L)} y={px(0.6)} w={px(2.0)} h={px(0.522)} />
        <Txt b={box(L, 1.6, 3.3, 1.4, T.CONTENTS_TITLE, { size: 34, color: C.background1 })} />
        {contents.rows.map(([n, t, p], i) => {
          const y = 1.68 + i * 0.58;
          return (
            <View key={n}>
              <IconDot x={5.15} y={y + 0.06} d={0.42} />
              <Txt b={box(5.15, y + 0.06, 0.42, 0.42, n, { size: 14, bold: true, color: C.accent1, align: "center" })} />
              <Txt b={box(5.85, y, 5.2, 0.54, t, { size: 17, bold: true, color: C.text2 })} />
              <Txt b={box(R - 0.8, y, 0.8, 0.54, p, { size: 15, color: C.accent4, align: "right" })} />
              <Rule x={px(5.15)} y={px(y + 0.57)} w={px(R - 5.15)} color={C.accent5} width={LW_075} />
            </View>
          );
        })}
        {contents.annexures.map(([t, p], i) => {
          const y = 1.68 + contents.rows.length * 0.58 + i * 0.34;
          return (
            <View key={t}>
              <Txt b={box(5.85, y + 0.08, 5.2, 0.34, t, { size: 13 })} />
              <Txt b={box(R - 0.8, y + 0.08, 0.8, 0.34, p, { size: 13, color: C.accent4, align: "right" })} />
            </View>
          );
        })}
      </LetterSlide>

      {plan ? (
        <ServicesPages d={d} plan={plan} understanding={understanding.slice(0, 2)} requirementCard={requirementCard} numberedColumn={numberedColumn} />
      ) : null}

      {plan ? null : (
      <>
      {/* 5-6. requirements */}
      <DividerSlide num={T.DIVIDERS.requirements[0]} title={T.DIVIDERS.requirements[1]} />
      <ContentSlide n={6} title={T.REQUIREMENTS_TITLE}>
        {requirementCard(L, "building", T.UNDERSTANDING_HEAD, understanding)}
        {requirementCard(L + cardW + 0.3, "check", T.SOLUTION_HEAD, T.solution(d.taxYear))}
      </ContentSlide>

      {/* 7-9. methodology */}
      <DividerSlide num={T.DIVIDERS.methodology[0]} title={T.DIVIDERS.methodology[1]} />
      <ContentSlide n={8} title={T.METHODOLOGY_TITLE}>
        <Txt b={box(L, TOP, CW, 0.55, T.METHODOLOGY_INTRO, { size: 12.5, valign: "top" })} />
        <Txt b={box(L, TOP + 0.7, 6, 0.3, T.KEY_ACTIVITIES, { size: 12.5 })} />
        <Txt b={box(L, TOP + 1.0, 4, 0.3, T.SCOPE_OF_WORK, { size: 13, bold: true, color: C.accent1 })} />
        {T.STEPS.map((t, i) => {
          const x = L + i * (sw + sg);
          const blue = i === 3;
          return (
            <View key={i}>
              <Shape
                x={px(x)}
                y={px(TOP + 1.35)}
                w={px(sw)}
                h={px(1.8)}
                r={px(0.14)}
                fill={blue ? C.accent1 : "FFFFFF"}
                line={{ color: blue ? C.accent1 : "FFFFFF", width: LW_075 }}
              />
              <Txt b={box(x + 0.2, TOP + 1.5, 1, 0.42, String(i + 1).padStart(2, "0"), { size: 22, bold: true, color: blue ? C.background1 : C.accent1 })} />
              <Txt b={box(x + 0.2, TOP + 1.95, sw - 0.4, 1.15, t, { size: 10.5, color: blue ? C.background1 : C.text1, valign: "top" })} />
            </View>
          );
        })}
        <Txt b={box(L, TOP + 3.4, 6, 0.3, T.KEY_ACTIVITIES, { size: 12.5 })} />
        <Txt b={box(L, TOP + 3.7, 4, 0.3, T.DELIVERABLES, { size: 13, bold: true, color: C.accent1 })} />
        {T.DELIVERABLE_ITEMS.map(([icon, t], i) => {
          const x = L + i * (dw + sg);
          return (
            <View key={icon}>
              <Card x={x} y={TOP + 4.05} w={dw} h={BOT - TOP - 4.05} r={0.14} />
              <IconDot x={x + 0.25} y={TOP + 4.225} d={0.6} />
              <Img name={icon} x={px(x + 0.4)} y={px(TOP + 4.375)} w={px(0.3)} h={px(0.3)} />
              <Txt b={box(x + 1.05, TOP + 4.1, dw - 1.25, 0.85, t, { size: 10.5 })} />
            </View>
          );
        })}
      </ContentSlide>

      <ContentSlide n={9} title={T.ASSUMPTIONS_TITLE}>
        {numberedColumn(T.ASSUMPTIONS.slice(0, 4), L, 1, 13, 11)}
        {numberedColumn(T.ASSUMPTIONS.slice(4), L + colW + 0.5, 5, 13, 11)}
      </ContentSlide>

      {/* 10-11. timeline */}
      <DividerSlide num={T.DIVIDERS.timeline[0]} title={T.DIVIDERS.timeline[1]} />
      <ContentSlide n={11} title={T.TIMELINE_TITLE}>
        <Txt b={box(L, TOP, CW, 0.6, T.timelineIntro(d.timeline.days), { size: 12.5, valign: "top" })} />
        <Card x={L} y={gy} w={CW} h={gh} r={0.14} />
        <Txt b={box(L + P, gy + 0.2, 3.0, 0.34, T.SCHEDULE_HEAD, { size: 12, bold: true, color: C.accent4 })} />
        {d.timeline.columns.map((t, i) => (
          <Txt key={i} b={box(gx + (i * gw) / 3, gy + 0.2, gw / 3, 0.34, t, { size: 12, bold: true, color: C.accent4, align: "center" })} />
        ))}
        {d.timeline.rows.map(({ label, start, span }, r) => {
          const color = barColours[r] ?? C.accent1;
          const yy = gy + 0.62 + r * 0.4;
          const bx = gx + (start * gw) / 3 + (start ? 0.08 : 0);
          const bw = (span * gw) / 3 - (start === 2 ? 0.08 : 0.16) + (start ? 0 : 0.08);
          return (
            <View key={r}>
              <Rule x={px(L + P)} y={px(yy)} w={px(CW - 2 * P)} color={C.accent3} width={LW_075} />
              <Txt b={box(L + P, yy, 2.9, 0.4, label, { size: 13, bold: true, color: C.text2 })} />
              <Shape x={px(bx)} y={px(yy + 0.1)} w={px(bw)} h={px(0.2)} r={px(0.1)} fill={color} line={{ color, width: LW_1 }} />
            </View>
          );
        })}
        <Card x={L} y={ny} w={CW} h={BOT - ny} r={0.14} />
        <Img name="info" x={px(L + P)} y={px(ny + 0.23)} w={px(0.28)} h={px(0.28)} />
        <Txt b={box(L + P + 0.4, ny + 0.2, 3, 0.34, T.NOTE_HEAD, { size: 13, bold: true, color: C.text2 })} />
        <Txt
          b={box(
            L + P,
            ny + 0.65,
            CW - 2 * P,
            BOT - ny - 0.8,
            T.NOTE_LINES.map(([text, bullet]): Para => (bullet ? { runs: [{ text }], bullet: "•", bulletX: 12, textX: 24 } : para({ text }))),
            { size: 10, valign: "top", spaceAfter: 2 },
          )}
        />
      </ContentSlide>

      {/* 12-14. fees */}
      <DividerSlide num={T.DIVIDERS.fees[0]} title={T.DIVIDERS.fees[1]} />
      <ContentSlide n={13} title={T.FEES_TITLE}>
        <Txt b={box(L, TOP, CW, 1.7, T.FEES_INTRO, { size: 13, valign: "top" })} />
        <FeeTable d={d} />
      </ContentSlide>

      <ContentSlide n={14} title={T.FEES_TITLE}>
        {numberedColumn(T.TERMS.slice(0, 4), L, 1, 12, 9)}
        {numberedColumn(T.TERMS.slice(4), L + colW + 0.5, 5, 12, 9)}
      </ContentSlide>
      </>
      )}
    </Document>
  );
}

/**
 * A proposal other than CT return filing, after the contents page (services-plan.ts): the same
 * layouts as the CT filing pages it replaces, with its own services.
 */
function ServicesPages({
  d,
  plan,
  understanding,
  requirementCard,
  numberedColumn,
}: {
  d: ProposalDocData;
  plan: ServicesPlan;
  understanding: string[];
  requirementCard: (x: number, icon: ImageName, head: string, items: readonly string[]) => ReactElement;
  numberedColumn: (items: readonly string[], x0: number, start: number, size: number, spaceAfter: number) => ReactElement;
}) {
  const cardW = (CW - 0.3) / 2;
  const colW = (CW - 0.5) / 2;
  const footer = plan.footer;
  const firstScope = plan.pages.scope + 1; // after the "Scope of Work" divider
  return (
    <>
      <DividerSlide num={T.SERVICES_DIVIDERS.requirements[0]} title={T.SERVICES_DIVIDERS.requirements[1]} />
      <ContentSlide n={6} title={T.REQUIREMENTS_TITLE} footer={footer}>
        {requirementCard(L, "building", T.UNDERSTANDING_HEAD, understanding)}
        {requirementCard(L + cardW + 0.3, "check", T.SOLUTION_HEAD, d.services.map((x) => x.name))}
      </ContentSlide>

      <DividerSlide num={T.SERVICES_DIVIDERS.scope[0]} title={T.SERVICES_DIVIDERS.scope[1]} />
      {plan.scopePages.map((page, i) => (
        <ContentSlide key={`scope-${i}`} n={firstScope + i} title={page.title} titleSize={page.titleSize} footer={footer}>
          <Shape x={px(SCOPE_CARD.x)} y={px(SCOPE_CARD.y)} w={px(SCOPE_CARD.w)} h={px(SCOPE_CARD.h)} r={px(0.16)} fill="FFFFFF" fillAlpha={0.7} />
          <IconDot x={SCOPE_CARD.x + 0.35} y={TOP + 0.35} d={0.6} />
          <Img name="file" x={px(SCOPE_CARD.x + 0.5)} y={px(TOP + 0.5)} w={px(0.3)} h={px(0.3)} />
          <Txt b={box(SCOPE_CARD.x + 1.15, TOP + 0.3, SCOPE_CARD.w - 1.5, 0.7, T.SCOPE_OF_WORK, { size: 18, bold: true, color: C.text2 })} />
          <Txt b={box(SCOPE_LIST.x, SCOPE_LIST.y, SCOPE_LIST.w, SCOPE_LIST.h, page.items.map(bulletPara), { size: SCOPE_LIST.size, valign: "top", spaceAfter: SCOPE_LIST.spaceAfter })} />
        </ContentSlide>
      ))}
      {plan.assumptionPages.map((page, i) => (
        <ContentSlide key={`assumptions-${i}`} n={firstScope + plan.scopePages.length + i} title={T.ASSUMPTIONS_TITLE} footer={footer}>
          {numberedColumn(page.left, L, page.start, ASSUMPTION_COL.size, ASSUMPTION_COL.spaceAfter)}
          {page.right.length ? numberedColumn(page.right, L + colW + 0.5, page.start + page.left.length, ASSUMPTION_COL.size, ASSUMPTION_COL.spaceAfter) : null}
        </ContentSlide>
      ))}

      <DividerSlide num={T.SERVICES_DIVIDERS.fees[0]} title={T.SERVICES_DIVIDERS.fees[1]} />
      <ContentSlide n={plan.pages.fees + 1} title={T.FEES_TITLE} footer={footer}>
        <Txt b={box(L, TOP, CW, 1.7, T.FEES_INTRO, { size: 13, valign: "top" })} />
        {plan.tableOnOwnPage ? null : <FeeTable d={d} headers={plan.feeHeaders} />}
      </ContentSlide>
      {plan.tableOnOwnPage ? (
        <ContentSlide n={plan.pages.fees + 2} title={T.FEES_TITLE} footer={footer}>
          <FeeTable d={d} headers={plan.feeHeaders} top={TOP} />
        </ContentSlide>
      ) : null}
      <ContentSlide n={plan.pages.last} title={T.FEES_TITLE} footer={footer}>
        {numberedColumn(T.TERMS.slice(0, 4), L, 1, 12, 9)}
        {numberedColumn(T.TERMS.slice(4), L + colW + 0.5, 5, 12, 9)}
      </ContentSlide>
    </>
  );
}

export async function buildProposalPdf(d: ProposalDocData): Promise<Buffer> {
  registerFonts();
  return renderToBuffer(<ProposalDocument d={d} />);
}

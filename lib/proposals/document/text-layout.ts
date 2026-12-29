/**
 * Line breaking and line placement for the PDF, done the way the approved PDF was made.
 *
 * The approved PDF is LibreOffice 24.2's rendering of the reference PowerPoint. LibreOffice
 * fills each line with as many words as fit ("first fit"); react-pdf would balance the lines
 * of a paragraph instead and break them in other places. So the PDF breaks the lines here,
 * with Poppins' own measurements, and places every line itself:
 *   - in a text box a line is 1.2 × the font size high (× the line spacing), rounded to
 *     1/100 mm as LibreOffice does (linePitch), and the first baseline sits one font size below
 *     the top of the box (plus the extra height when the line spacing is above 1), both
 *     measured from the approved PDF; table cells differ (TABLE_CELL_METRICS);
 *   - a line may break after a space, or after a hyphen or slash that is followed by a letter
 *     ("follow-up", "and/or"), as LibreOffice allows.
 * Pure: the caller passes in how wide a piece of text is.
 */

export interface Run {
  text: string;
  bold?: boolean;
  /** hex, no "#" */
  color?: string;
}

export interface Para {
  runs: Run[];
  /** "•" or "1.": drawn at bulletX on the first line; every line of text starts at textX. */
  bullet?: string;
  bulletX?: number;
  textX?: number;
  /** points after the paragraph */
  spaceAfter?: number;
}

/** A text box, in points (x, y = top left). */
export interface TextBox {
  x: number;
  y: number;
  w: number;
  h: number;
  size: number;
  /** hex, no "#" */
  color: string;
  bold?: boolean;
  /** line spacing multiple (PowerPoint lineSpacingMultiple), default 1 */
  lineSpacing?: number;
  valign?: "top" | "middle";
  align?: "left" | "center" | "right";
  paras: Para[];
  /**
   * Line height and where the first baseline sits, as shares of the font size. Text boxes
   * use TEXT_BOX_METRICS; table cells, where LibreOffice uses the font's own height
   * (ascent 1050 + descent 350 per 1000), TABLE_CELL_METRICS.
   */
  metrics?: { pitch: number; first: number };
}

export interface PlacedRun {
  text: string;
  bold: boolean;
  color: string;
}

export interface PlacedLine {
  /** left edge of the line's text */
  x: number;
  baseline: number;
  size: number;
  width: number;
  runs: PlacedRun[];
  bullet?: { text: string; x: number; color: string };
}

/** How wide `text` is, in points, set in Poppins (bold or regular) at `size`. */
export type Measure = (text: string, bold: boolean, size: number) => number;

/** LibreOffice's single line height in a text box, and its first baseline, as shares of the font size. */
export const TEXT_BOX_METRICS = { pitch: 1.2, first: 1 } as const;
/** In a table cell: Poppins' ascent + descent, and its ascent. */
export const TABLE_CELL_METRICS = { pitch: 1.4, first: 1.05 } as const;

type Piece = PlacedRun;

/** Splits a run into pieces that a line may end after. */
function pieces(run: Run, box: TextBox): Piece[] {
  const parts = run.text.match(/\S*?[-/](?=\p{L})|\S+\s*|\s+/gu) ?? [];
  return parts.map((text) => ({ text, bold: run.bold ?? box.bold ?? false, color: run.color ?? box.color }));
}

/** Pieces of the same style next to each other, joined (so kerning between them counts). */
function merge(line: Piece[]): PlacedRun[] {
  const out: PlacedRun[] = [];
  for (const p of line) {
    const last = out[out.length - 1];
    if (last && last.bold === p.bold && last.color === p.color) last.text += p.text;
    else out.push({ ...p });
  }
  const tail = out[out.length - 1];
  if (tail) tail.text = tail.text.replace(/\s+$/, "");
  return out.filter((r) => r.text.length > 0);
}

function widthOf(runs: PlacedRun[], size: number, measure: Measure): number {
  return runs.reduce((sum, r) => sum + measure(r.text, r.bold, size), 0);
}

/** First fit: as many pieces on a line as fit the width (trailing spaces don't count). */
function breakLines(para: Para, box: TextBox, width: number, measure: Measure): PlacedRun[][] {
  const all = para.runs.flatMap((r) => pieces(r, box));
  const lines: PlacedRun[][] = [];
  let current: Piece[] = [];
  for (const p of all) {
    if (current.length === 0 && /^\s+$/.test(p.text)) continue; // a line never starts with spaces
    const candidate = [...current, p];
    if (current.length > 0 && widthOf(merge(candidate), box.size, measure) > width + 0.01) {
      lines.push(merge(current));
      current = /^\s+$/.test(p.text) ? [] : [p];
    } else {
      current = candidate;
    }
  }
  if (current.length > 0 || lines.length === 0) lines.push(merge(current));
  return lines;
}

/** LibreOffice works in 1/100 mm: one of them, in points. */
const HMM = 72 / 2540;

/**
 * The distance from one baseline to the next, as LibreOffice works it out (checked on every
 * paragraph of the approved PDF): the font height rounded to 1/100 mm, times the line height
 * share, rounded; a line spacing above 1 then multiplies that, rounded down.
 */
export function linePitch(size: number, pitchShare: number, spacing = 1): number {
  const fontHeight = Math.round(size / HMM);
  const single = Math.round(pitchShare * fontHeight);
  return Math.floor(single * spacing + 1e-9) * HMM;
}
/** Space after a paragraph, rounded to 1/100 mm like LibreOffice. */
const paraSpace = (points: number | undefined) => Math.round((points ?? 0) / HMM) * HMM;

export function layoutTextBox(box: TextBox, measure: Measure): PlacedLine[] {
  const spacing = box.lineSpacing ?? 1;
  const m = box.metrics ?? TEXT_BOX_METRICS;
  const pitch = linePitch(box.size, m.pitch, spacing);
  // the extra height of a line spacing above 1 goes above the text
  const firstOffset = m.first * box.size + pitch - linePitch(box.size, m.pitch);

  const laid = box.paras.map((para) => {
    const textX = para.textX ?? 0;
    return { para, textX, lines: breakLines(para, box, box.w - textX, measure) };
  });
  const lineCount = laid.reduce((n, p) => n + p.lines.length, 0);
  const gaps = laid.slice(0, -1).reduce((n, p) => n + paraSpace(p.para.spaceAfter), 0);
  const blockHeight = lineCount * pitch + gaps;
  const top = box.valign === "middle" ? box.y + (box.h - blockHeight) / 2 : box.y;

  const out: PlacedLine[] = [];
  let baseline = top + firstOffset;
  laid.forEach(({ para, textX, lines }, pi) => {
    lines.forEach((runs, li) => {
      const width = widthOf(runs, box.size, measure);
      const free = box.w - textX - width;
      const x = box.x + textX + (box.align === "center" ? free / 2 : box.align === "right" ? free : 0);
      out.push({
        x,
        baseline,
        size: box.size,
        width,
        runs,
        bullet: li === 0 && para.bullet ? { text: para.bullet, x: box.x + (para.bulletX ?? 0), color: box.color } : undefined,
      });
      baseline += pitch;
    });
    if (pi < laid.length - 1) baseline += paraSpace(para.spaceAfter);
  });
  return out;
}

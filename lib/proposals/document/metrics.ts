import "server-only";
import * as fontkit from "fontkit";
import { FONT_FILES } from "./assets";
import type { Measure } from "./text-layout";

/**
 * How wide Poppins text is, as LibreOffice drew it in the approved PDF. Used to break lines
 * (PDF), to draw them (PDF) and to decide what fits on a page (PDF and PowerPoint alike).
 */

let faces: { regular: fontkit.Font; bold: fontkit.Font } | null = null;
function openFace(file: string): fontkit.Font {
  const f = fontkit.openSync(file);
  if ("fonts" in f) throw new Error(`Expected one font in ${file}`);
  return f;
}
/** How wide text is with Poppins' own letter widths (what react-pdf draws; Poppins has no kerning). */
export function naturalWidth(text: string, bold: boolean, size: number): number {
  faces ??= { regular: openFace(FONT_FILES.regular), bold: openFace(FONT_FILES.bold) };
  const face = bold ? faces.bold : faces.regular;
  return (face.layout(text).advanceWidth / face.unitsPerEm) * size;
}

/**
 * LibreOffice draws Poppins a little tighter or looser than its own letter widths, by a steady
 * amount for each font size (it places every letter on its own rounding grid). Measured on every
 * line of the approved PDF: its line length ÷ Poppins' width of the same text. Each line here is
 * drawn to that length (a tiny letter spacing). Sizes not in the approved PDF: 1.
 */
const LIBREOFFICE_WIDTH: Record<number, number> = {
  9: 1.0003,
  10: 0.996,
  10.5: 0.9926,
  12: 0.9982,
  12.5: 0.9974,
  13: 0.9973,
  14: 1.0017,
  17: 1.0013,
  18: 0.999,
  20: 1.0009,
  34: 0.9977,
  36: 0.9993,
  52: 0.9985,
  54: 0.9997,
};

/**
 * Where LibreOffice decides line breaks with a different width than it draws. At 12 pt it keeps
 * "date." off a line that its drawn width would hold (fees page, term 3), so its breaking width
 * is at least 0.9988 × Poppins'; every other 12 pt break of the approved PDF allows up to 1.0021.
 * 1 is inside that range. For every other size, the drawn factor gives all the approved breaks.
 */
const LIBREOFFICE_WRAP_WIDTH: Record<number, number> = { 12: 1 };

/** How wide text is for line breaking: so lines break where the approved PDF's do. */
export const measure: Measure = (text, bold, size) => naturalWidth(text, bold, size) * (LIBREOFFICE_WRAP_WIDTH[size] ?? LIBREOFFICE_WIDTH[size] ?? 1);
/** How long a line is drawn: as in the approved PDF. */
export const drawnWidth = (text: string, bold: boolean, size: number) => naturalWidth(text, bold, size) * (LIBREOFFICE_WIDTH[size] ?? 1);

/** Poppins Regular (the bullet dot's shape). */
export function regularFace(): fontkit.Font {
  faces ??= { regular: openFace(FONT_FILES.regular), bold: openFace(FONT_FILES.bold) };
  return faces.regular;
}

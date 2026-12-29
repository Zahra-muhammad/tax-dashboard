/**
 * The approved proposal design's grid and colours (proposal-template/DESIGN.md), taken from
 * proposal-template/reference/build-reference.js. Shared by the PowerPoint and the PDF, so
 * both put everything in the same place. Inches, like the reference; the PDF uses 1 in = 72 pt.
 */

/** Slide size, 16:9 (pptxgenjs LAYOUT_WIDE). */
export const W = 13.333;
export const H = 7.5;
/** Left and right edges, content width, where content starts and ends. */
export const L = 0.75;
export const R = 12.58;
export const CW = R - L;
export const TOP = 1.6;
export const BOT = 6.6;

/** DESIGN.md colours. */
export const HEX = {
  navy: "0B2545",
  ink: "1B2433",
  blue: "0057A8",
  bright: "2F80ED",
  sky: "9CC9F5",
  slate: "6B7A90",
  tint: "E6EEF8",
  light: "F3F6FA",
  white: "FFFFFF",
} as const;

/**
 * The reference wrote theme ("scheme") colours; these are the hex values its theme gave them
 * (build-reference.js THEME): text1 = dk1, text2 = dk2, background1 = lt1, accent1-5.
 */
export const C = {
  text1: HEX.ink,
  text2: HEX.navy,
  background1: HEX.white,
  accent1: HEX.blue,
  accent2: HEX.bright,
  accent3: HEX.sky,
  accent4: HEX.slate,
  accent5: HEX.tint,
} as const;

export const FONT = "Poppins";

/** Points per inch, for the PDF. */
export const PT = 72;

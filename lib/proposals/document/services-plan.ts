import "server-only";
import { listOfNames, type ProposalDocData } from "./data";
import { BOT, C, CW, L, PT, TOP } from "./layout";
import { measure } from "./metrics";
import { layoutTextBox, type Para, type TextBox } from "./text-layout";
import * as T from "./wording";

/**
 * A proposal other than CT return filing, in the approved design (user, 29 Dec 2026). Pages:
 *   1 cover · 2-3 letter · 4 contents · divider "Your Requirements" · requirements
 *   divider "Scope of Work" · one page per service (more when its scope is long)
 *   "Assumptions and Limitations" (when there are any) · divider "Professional Fees"
 *   fees (the table on a page of its own when there are more than 3 lines) · terms
 * The PowerPoint and the PDF use this one plan, so their pages match. What fits on a page is
 * measured with the approved PDF's letter widths (metrics.ts).
 */

const px = (inches: number) => inches * PT;

/** Where the pages' text goes (inches), shared by the two builders. */
export const SCOPE_CARD = { x: L, y: TOP, w: CW, h: BOT - TOP };
export const SCOPE_LIST = { x: L + 0.35, y: TOP + 1.25, w: CW - 0.7, h: BOT - TOP - 1.55, size: 14, spaceAfter: 10 };
export const ASSUMPTION_COL = { w: (CW - 0.5) / 2, h: BOT - TOP, size: 13, spaceAfter: 11 };
/** The page title's size: the approved 36 pt, smaller for a long service name. */
const TITLE = { w: 10.5, size: 36, min: 24 };

export const bulletPara = (text: string): Para => ({ runs: [{ text }], bullet: "•", bulletX: 0, textX: 16 });
export const numberPara = (text: string, n: number): Para => ({ runs: [{ text }], bullet: `${n}.`, bulletX: 0, textX: 27 });

export interface ServicesPlan {
  scopePages: { title: string; titleSize: number; items: string[] }[];
  /** two numbered columns a page, numbered on from page to page */
  assumptionPages: { start: number; left: string[]; right: string[] }[];
  /** more than 3 fee lines: the table goes on its own page, after the paragraph */
  tableOnOwnPage: boolean;
  pages: { requirements: number; scope: number; fees: number; last: number };
  letter: [string, string, string];
  contents: ReturnType<typeof T.servicesContents>;
  feeHeaders: [string, string, string];
  footer: string;
}

/** Does this list fit in the box? (the last line's lowest point, Poppins' descent 0.35 em) */
function fits(paras: Para[], b: { x: number; y: number; w: number; h: number; size: number; spaceAfter: number }): boolean {
  if (paras.length === 0) return true;
  const box: TextBox = {
    x: px(b.x),
    y: px(b.y),
    w: px(b.w),
    h: px(b.h),
    size: b.size,
    color: C.text1,
    valign: "top",
    paras: paras.map((p) => ({ ...p, spaceAfter: b.spaceAfter })),
  };
  const lines = layoutTextBox(box, measure);
  const last = lines[lines.length - 1];
  return !last || last.baseline + 0.35 * b.size <= box.y + box.h + 0.01;
}

/** Fills pages in order; an item too long for a page of its own still gets one. */
function paginate(items: string[], toPara: (t: string, i: number) => Para, b: Parameters<typeof fits>[1]): string[][] {
  const pages: string[][] = [];
  let page: string[] = [];
  let offset = 0;
  for (const item of items) {
    const next = [...page, item];
    if (page.length && !fits(next.map((t, i) => toPara(t, offset + i)), b)) {
      pages.push(page);
      offset += page.length;
      page = [item];
    } else page = next;
  }
  if (page.length) pages.push(page);
  return pages;
}

function titleSize(title: string): number {
  let size = TITLE.size;
  while (size > TITLE.min && measure(title, false, size) > px(TITLE.w)) size -= 2;
  return size;
}

export function servicesPlan(d: ProposalDocData): ServicesPlan {
  const scopeBox = { ...SCOPE_LIST };
  const scopePages = d.services.flatMap((s) =>
    paginate(s.scope, (t) => bulletPara(t), scopeBox).map((items) => ({ title: s.name, titleSize: titleSize(s.name), items })),
  );
  // the assumptions: down the left column, then the right, then a new page
  const col = { x: 0, y: TOP, w: ASSUMPTION_COL.w, h: ASSUMPTION_COL.h, size: ASSUMPTION_COL.size, spaceAfter: ASSUMPTION_COL.spaceAfter };
  const columns = paginate(d.assumptions, (t, i) => numberPara(t, i + 1), col);
  const assumptionPages: ServicesPlan["assumptionPages"] = [];
  let n = 1;
  for (let i = 0; i < columns.length; i += 2) {
    const left = columns[i] ?? [];
    const right = columns[i + 1] ?? [];
    assumptionPages.push({ start: n, left, right });
    n += left.length + right.length;
  }
  const tableOnOwnPage = d.fees.lines.length > 3;
  // 1 cover, 2-3 letter, 4 contents, 5 divider, 6 requirements, 7 divider, then the scope pages
  const requirements = 5;
  const scope = 7;
  const fees = scope + 1 + scopePages.length + assumptionPages.length;
  const last = fees + 1 + (tableOnOwnPage ? 1 : 0) + 1;
  const pages = { requirements, scope, fees, last };
  return {
    scopePages,
    assumptionPages,
    tableOnOwnPage,
    pages,
    letter: T.letterParagraphsFor(d.clientName, listOfNames(d.services.map((s) => s.name))),
    contents: T.servicesContents(pages),
    feeHeaders: T.feeHeaders(d.taxLabel),
    footer: T.footerCentre(d.taxLabel),
  };
}


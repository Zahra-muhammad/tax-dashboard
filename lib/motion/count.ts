/**
 * For numbers that count up on screen: find the number inside a piece of text
 * ("AED 13,000", "44,500.00", "12", "-1,250.50") and write any other number the same way
 * (same decimals, same thousands commas, same words around it). Pure, tested in
 * tests/unit/count-up.test.ts.
 */

export interface NumberInText {
  before: string;
  after: string;
  value: number;
  decimals: number;
  grouped: boolean;
}

const NUMBER = /-?\d{1,3}(?:,\d{3})+(?:\.\d+)?|-?\d+(?:\.\d+)?/;

export function numberInText(text: string): NumberInText | null {
  const m = NUMBER.exec(text);
  if (!m) return null;
  const raw = m[0];
  const dot = raw.indexOf('.');
  const value = Number(raw.replace(/,/g, ''));
  if (!Number.isFinite(value)) return null;
  return {
    before: text.slice(0, m.index),
    after: text.slice(m.index + raw.length),
    value,
    decimals: dot === -1 ? 0 : raw.length - dot - 1,
    // 1,000 and up are written with commas; numbers that had no room for one count as grouped
    grouped: raw.includes(',') || Math.abs(value) < 1000,
  };
}

export function writeLike(n: number, like: NumberInText): string {
  const body = n.toLocaleString('en-US', { minimumFractionDigits: like.decimals, maximumFractionDigits: like.decimals, useGrouping: like.grouped });
  return `${like.before}${body}${like.after}`;
}

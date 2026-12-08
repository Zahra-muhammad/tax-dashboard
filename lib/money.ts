/**
 * Money helpers. All amounts are whole FILS (1 AED = 100 fils), never
 * floating-point numbers. Rates are basis points (500 = 5%).
 */

export type Fils = number;

function assertFils(value: number, label = "amount"): void {
  if (!Number.isSafeInteger(value)) throw new Error(`${label} must be a whole number of fils`);
}

/**
 * "AED 12,500" (whole dirhams) or "AED 12,500.50" when there are fils.
 * Negative amounts show as "-AED 1,000".
 */
export function formatAed(fils: Fils): string {
  assertFils(fils);
  const negative = fils < 0;
  const abs = Math.abs(fils);
  const aed = Math.trunc(abs / 100);
  const rest = abs % 100;
  const whole = aed.toLocaleString("en-US");
  const text = rest === 0 ? `AED ${whole}` : `AED ${whole}.${String(rest).padStart(2, "0")}`;
  return negative ? `-${text}` : text;
}

/** "12,500" without the "AED" prefix, for tiles and tables that say "All amounts in AED". */
export function formatAedAmount(fils: Fils): string {
  return formatAed(fils).replace("AED ", "");
}

/**
 * Parses what a person types ("12,500", "12500.5", "AED 1,000.25") into fils,
 * without ever going through a floating-point number. Returns null if invalid.
 */
export function parseAedToFils(input: string): Fils | null {
  const cleaned = input.replace(/aed/i, "").replace(/[,\s]/g, "");
  const m = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(cleaned);
  if (!m) return null;
  const sign = m[1] === "-" ? -1 : 1;
  const whole = m[2] ?? "0";
  const decimals = (m[3] ?? "").padEnd(2, "0");
  const fils = Number(whole) * 100 + Number(decimals);
  if (!Number.isSafeInteger(fils)) return null;
  return sign * fils;
}

/**
 * VAT on an amount, rounded half-up to the fils, worked out ONCE on the
 * document total (never per line). Integer maths only:
 *   vat = (amount × rate_bp + 5000) ÷ 10000, rounded down = half-up for amounts ≥ 0.
 * Matches public.vat_half_up() in the database.
 */
export function vatHalfUp(amountFils: Fils, rateBp: number): Fils {
  assertFils(amountFils);
  if (amountFils < 0) throw new Error("VAT is worked out on amounts of 0 or more");
  if (!Number.isSafeInteger(rateBp) || rateBp < 0) throw new Error("rate must be whole basis points, 0 or more");
  const vat = (BigInt(amountFils) * BigInt(rateBp) + 5000n) / 10000n;
  return Number(vat);
}

export function sumFils(values: readonly Fils[]): Fils {
  let total = 0n;
  for (const v of values) {
    assertFils(v);
    total += BigInt(v);
  }
  const n = Number(total);
  if (!Number.isSafeInteger(n)) throw new Error("total is too large");
  return n;
}

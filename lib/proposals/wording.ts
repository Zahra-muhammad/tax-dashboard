/**
 * The proposal's wording: standard text per section (from Settings → Services),
 * which staff can edit sentence by sentence before sending. Edits are saved in
 * proposals.body_overrides. Pure functions.
 */
import type { PaymentTerm } from "./plan";

export interface WordingService {
  code: string;
  name: string;
  scope_text: string | null;
  assumptions_text: string | null;
  exclusions_text: string | null;
  checklist: string[];
}

export interface Wording {
  intro: string;
  scope: Record<string, string>;
  assumptions: string;
  exclusions: string;
  payment_terms: string;
  closing: string;
}

export const PAYMENT_TERM_TEXT: Record<PaymentTerm, string> = {
  advance_100: "100% of the fees is payable in advance, on acceptance of this proposal. Work starts once payment has been received.",
  on_submission: "Fees are invoiced when each return or application is submitted to the FTA.",
  on_completion: "Fees are invoiced when each piece of work is completed.",
  split_50_50: "50% of the fees is payable in advance, on acceptance of this proposal, and 50% when the draft is sent to you for approval.",
  retainer: "Fees are invoiced on the same date each period for as long as the engagement runs.",
};

/**
 * The app's own stand-in sentences, used when Settings → Services has nothing written. The A4
 * proposal prints them; the approved design doesn't (its wording comes only from FinApt).
 */
export const STANDARD_ASSUMPTION = "Our fees assume the information you give us is complete and accurate, and is provided on time.";
export const STANDARD_EXCLUSION = "Anything not listed in the scope above is excluded and would be quoted separately.";
export const standardScope = (serviceName: string) => `${serviceName}, as described in this proposal.`;

export function defaultWording(clientName: string, term: PaymentTerm, services: WordingService[]): Wording {
  const scope: Record<string, string> = {};
  for (const s of services) scope[s.code] = s.scope_text?.trim() || standardScope(s.name);
  const join = (k: "assumptions_text" | "exclusions_text") =>
    services
      .map((s) => s[k]?.trim())
      .filter((t): t is string => Boolean(t))
      .join("\n\n");
  return {
    intro: `Thank you for the opportunity to support ${clientName}. This proposal sets out the services we will provide, the documents we will need from you, and our fees.`,
    scope,
    assumptions: join("assumptions_text") || STANDARD_ASSUMPTION,
    exclusions: join("exclusions_text") || STANDARD_EXCLUSION,
    payment_terms: PAYMENT_TERM_TEXT[term],
    closing: "To accept this proposal, please reply to this email. We look forward to working with you.",
  };
}

const textMap = (v: unknown): Record<string, string> =>
  v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([, x]) => typeof x === "string")) as Record<string, string> : {};

/** Staff edits win over the standard wording. */
export function applyOverrides(base: Wording, overrides: unknown): Wording {
  const o = overrides && typeof overrides === "object" && !Array.isArray(overrides) ? (overrides as Record<string, unknown>) : {};
  const str = (k: keyof Omit<Wording, "scope">) => (typeof o[k] === "string" && (o[k] as string).trim() ? (o[k] as string) : base[k]);
  return {
    intro: str("intro"),
    scope: { ...base.scope, ...textMap(o.scope) },
    assumptions: str("assumptions"),
    exclusions: str("exclusions"),
    payment_terms: str("payment_terms"),
    closing: str("closing"),
  };
}

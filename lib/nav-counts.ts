/** Turns the database's sidebar_counts() result into the counts the sidebar shows. */
import { z } from "zod";
import type { NavCounts, TaxCode } from "./auth/permissions";

const schema = z.object({
  clients: z.coerce.number().int().min(0),
  open_proposals: z.coerce.number().int().min(0),
  open_by_tax: z.record(z.string(), z.coerce.number().int().min(0)),
});

/** services.tax in the database → the menu's tax codes */
const TAX: Record<string, TaxCode> = { CT: "ct", VAT: "vat", TP: "tp", EINV: "einvoicing", P2: "pillar-two" };

/** Returns undefined when the data is missing or malformed: the sidebar then simply shows no counts. */
export function parseNavCounts(raw: unknown): NavCounts | undefined {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return undefined;
  const openByTax: Partial<Record<TaxCode, number>> = {};
  for (const [tax, n] of Object.entries(parsed.data.open_by_tax)) {
    const code = TAX[tax];
    if (code) openByTax[code] = n;
  }
  return { clients: parsed.data.clients, openProposals: parsed.data.open_proposals, openByTax };
}

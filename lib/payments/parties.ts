/**
 * Who a tax invoice or credit note is from and to. Section 5A: FinApt's name, address
 * and TRN, and the client's name, address and TRN (if registered). The database keeps
 * them on the document when it is issued, so a later change to Settings or to the
 * client record never changes a document that has been issued.
 */
export interface Party {
  name: string;
  address: string | null;
  trn: string | null;
}

/** The details kept on an issued document; null for one issued before they were kept. */
export function keptParty(name: unknown, address: unknown, trn: unknown): Party | null {
  if (typeof name !== "string" || !name) return null;
  return { name, address: typeof address === "string" ? address : null, trn: typeof trn === "string" ? trn : null };
}

export interface PartySource {
  supplier_name: string | null;
  supplier_address: string | null;
  supplier_trn: string | null;
  customer_name: string | null;
  customer_address: string | null;
  customer_trn: string | null;
  /** FinApt in Settings now */
  company: Party;
  /** the client record now */
  client: { legal_name: string; address: string | null; vat_trn: string | null };
}

/** As kept when the invoice was issued; for one not issued yet, as they are now. */
export function invoiceParties(inv: PartySource): { supplier: Party; customer: Party } {
  return {
    supplier: keptParty(inv.supplier_name, inv.supplier_address, inv.supplier_trn) ?? inv.company,
    customer: keptParty(inv.customer_name, inv.customer_address, inv.customer_trn) ?? { name: inv.client.legal_name, address: inv.client.address, trn: inv.client.vat_trn },
  };
}

/** What stops a tax invoice being issued now (the database refuses it too). */
export function issueBlockers(inv: Pick<PartySource, "company" | "client">): string[] {
  const out: string[] = [];
  if (!inv.company.address || !inv.company.trn) out.push("FinApt's address and VAT TRN aren't in Settings → General yet.");
  if (!inv.client.address?.trim()) out.push("The client's address isn't on the client record yet.");
  return out;
}

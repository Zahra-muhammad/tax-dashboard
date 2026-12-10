/**
 * An invoice a person makes themselves (no proposal): what it is for, the amount before VAT
 * and the dates. Pure functions. It is saved as "to raise" with trigger "manual"; the number,
 * the tax details and the email all come from "Raise invoice", like every other invoice, so
 * invoice numbers stay without gaps.
 */
import { z } from "zod";
import { parseAedToFils, vatHalfUp } from "../money";
import { isIsoDate, type IsoDate } from "../tax-rules/dates";

const blankToNull = (v: unknown) => (v === "" || v === undefined ? null : v);

export const manualInvoiceSchema = z.object({
  client_id: z.uuid("Choose a client."),
  task_id: z.preprocess(blankToNull, z.uuid().nullable()),
  description: z.string().trim().min(3, "Say what the invoice is for.").max(500, "Keep the description under 500 characters."),
  amount: z.string(),
  date_of_supply: z.string().refine(isIsoDate, "Use a real date."),
  raise_from: z.string().refine(isIsoDate, "Use a real date."),
});

export type ManualInvoiceErrors = Partial<Record<keyof z.infer<typeof manualInvoiceSchema>, string>>;

export interface ManualInvoiceRow {
  client_id: string;
  task_id: string | null;
  description: string;
  trigger_event: "manual";
  date_of_supply: IsoDate;
  raise_from: IsoDate;
  vat_rate_bp: number;
  amount_fils: number;
  vat_fils: number;
  total_fils: number;
}

/** Checks the form and works out the VAT once, on the total. `vatRateBp` is today's rate from the tax rules. */
export function manualInvoice(input: Record<string, unknown>, vatRateBp: number, today: IsoDate): { row: ManualInvoiceRow } | { errors: ManualInvoiceErrors } {
  const parsed = manualInvoiceSchema.safeParse(input);
  const errors: ManualInvoiceErrors = {};
  if (!parsed.success) for (const i of parsed.error.issues) errors[i.path[0] as keyof ManualInvoiceErrors] ??= i.message;
  const amount = parseAedToFils(String(input.amount ?? ""));
  if (amount === null || amount <= 0) errors.amount = "Enter the amount before VAT, in AED (for example 3,500).";
  if (parsed.success && parsed.data.date_of_supply > today) errors.date_of_supply = "The date of supply can't be in the future.";
  if (!parsed.success || amount === null || Object.keys(errors).length > 0) return { errors };
  const vat = vatHalfUp(amount, vatRateBp);
  const { client_id, task_id, description, date_of_supply, raise_from } = parsed.data;
  return {
    row: {
      client_id,
      task_id,
      description,
      trigger_event: "manual",
      date_of_supply: date_of_supply as IsoDate,
      raise_from: raise_from as IsoDate,
      vat_rate_bp: vatRateBp,
      amount_fils: amount,
      vat_fils: vat,
      total_fils: amount + vat,
    },
  };
}

/** Only an invoice made by hand and not raised yet can be changed; the others follow their proposal, or are final. */
export function canEditInvoice(inv: { status: string; trigger_event: string; proposal_id: string | null; issued_at: string | null }): boolean {
  return inv.status === "to_raise" && inv.trigger_event === "manual" && !inv.proposal_id && !inv.issued_at;
}

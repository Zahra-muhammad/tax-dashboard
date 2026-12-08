/** One row of the Clients list, shared by the real page and the preview. */
import { z } from "zod";
import { CLIENT_STATUSES } from "./schema";

export const clientListRowSchema = z.object({
  id: z.uuid(),
  legal_name: z.string(),
  status: z.enum(CLIENT_STATUSES),
  tax_treatment: z.string().nullable(),
  ct_trn: z.string().nullable(),
  vat_trn: z.string().nullable(),
  trade_license_no: z.string().nullable(),
  trade_license_expiry: z.string().nullable(),
  emirates_id_masked: z.string().nullable(),
  emirates_id_expiry: z.string().nullable(),
  passport_expiry: z.string().nullable(),
  owner: z.object({ full_name: z.string() }).nullable(),
});

export type ClientListRow = z.infer<typeof clientListRowSchema>;

/** The search box and filters on the Clients list (empty string = not set). */
export interface ClientListFilters {
  q: string;
  status: string;
  treatment: string;
  owner: string;
  service: string;
}

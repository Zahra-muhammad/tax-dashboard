/**
 * The calculator opened from a task starts with the client's details from the client record
 * (legal name, TRN, financial year, client type, tax treatment). Those answers show
 * "from client record" on screen for as long as they still equal the record.
 *
 * The client NAME found in uploaded files is still never filled in by itself (the engine
 * offers a "Use … from the file" button); the client record is FinApt's own data, so it is.
 * Pure functions.
 */
import { setProfileByUser } from "@/lib/calculator/engine/autofill";
import type { LegalForm, Profile, Workspace } from "@/lib/calculator/engine/types";

export type CalcType = "ct" | "vat";

export interface ClientRecordPrefill {
  legalName: string;
  ctTrn: string | null;
  vatTrn: string | null;
  /** clients.client_type: mainland | free_zone | qfzp | individual | group_member */
  clientType: string | null;
  /** clients.legal_form: juridical_person | natural_person | foundation | foreign_branch */
  legalForm: string | null;
  /** clients.tax_treatment: standard | sbr | qfzp | exempt */
  taxTreatment: string | null;
  /** the task's tax period */
  periodStart: string | null;
  periodEnd: string | null;
}

type Patch = Partial<Profile> & { clientName?: string; trn?: string };

/** The calculator's legal form for this client, only where the record says it plainly. */
function legalFormFor(rec: ClientRecordPrefill): LegalForm | undefined {
  if (rec.taxTreatment === "qfzp" || rec.clientType === "qfzp") return "qfzp";
  if (rec.clientType === "mainland") return "mainland";
  if (rec.clientType === "free_zone") return "free_zone";
  return undefined; // "group_member" may or may not be a tax group: left for staff
}

/** The answers the client record gives, as a profile patch. */
export function recordPatch(rec: ClientRecordPrefill, type: CalcType): Patch {
  const patch: Patch = {};
  if (rec.legalName.trim()) patch.clientName = rec.legalName.trim();
  const trn = type === "vat" ? rec.vatTrn : rec.ctTrn;
  if (trn) patch.trn = trn;
  const form = legalFormFor(rec);
  if (form) patch.legalForm = form;
  if (rec.legalForm === "natural_person" || rec.clientType === "individual") patch.businessType = "natural_person";
  if (rec.taxTreatment === "sbr") patch.electSBR = true;
  else if (rec.taxTreatment === "standard") patch.electSBR = false;
  if (rec.periodStart) patch.periodStart = rec.periodStart;
  if (rec.periodEnd) patch.periodEnd = rec.periodEnd;
  return patch;
}

/** A new calculation for a task: an empty workspace with the client record's answers filled in. */
export function prefillWorkspace(ws: Workspace, rec: ClientRecordPrefill, type: CalcType): Workspace {
  return setProfileByUser(ws, recordPatch(rec, type));
}

/** The profile answers that still equal the client record (shown as "from client record"). */
export function fieldsFromRecord(ws: Workspace, rec: ClientRecordPrefill | null, type: CalcType): Set<string> {
  const out = new Set<string>();
  if (!rec) return out;
  for (const [key, value] of Object.entries(recordPatch(rec, type))) {
    const current = key === "clientName" ? ws.clientName : key === "trn" ? ws.trn : (ws.profile as unknown as Record<string, unknown>)[key];
    if (current === value) out.add(key);
  }
  return out;
}

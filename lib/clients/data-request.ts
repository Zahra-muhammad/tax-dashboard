/**
 * A client's data request under the UAE Personal Data Protection Law (Federal Decree-Law
 * No. 45 of 2021): everything FinApt holds about one client, one sheet per kind of record.
 * Section 5A: "Admin can export a client's data on request."
 *
 * Pure: the route (app/api/clients/[id]/export) reads the records; this builds the sheets.
 * If any part couldn't be read, there is no file at all: a data request must never be
 * answered with a file that silently leaves something out.
 */

export const DATA_REQUEST_SHEETS = ["Client", "Identity", "Contacts", "Documents", "Communication", "Tasks", "Proposals", "Invoices", "Payments"] as const;
export type DataRequestSheet = (typeof DATA_REQUEST_SHEETS)[number];

type Flat = Record<string, string | number | null>;

export interface Part {
  data: unknown[] | null;
  error?: { message: string } | null;
}

/** Plain values stay as they are; anything else (a list, an object) becomes JSON text. */
function flatten(rows: unknown[] | null): Flat[] {
  return (rows ?? []).map((r) =>
    Object.fromEntries(
      Object.entries(r as Record<string, unknown>).map(([k, v]) => [k, v === null || typeof v === "string" || typeof v === "number" ? v : JSON.stringify(v)]),
    ),
  );
}

/** The sheets, or the parts that couldn't be read (then no file is made). */
export function dataRequestSheets(parts: Record<DataRequestSheet, Part>): { sheets: { name: string; rows: Flat[] }[] } | { failed: DataRequestSheet[] } {
  const failed = DATA_REQUEST_SHEETS.filter((name) => parts[name].error);
  if (failed.length) return { failed };
  return { sheets: DATA_REQUEST_SHEETS.map((name) => ({ name, rows: flatten(parts[name].data) })) };
}

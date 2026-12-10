/**
 * Client document rules. Files go straight from the browser to the PRIVATE
 * storage bucket using a one-time signed upload link created on the server
 * (so large scans never pass through the app server), then the server records
 * the document.
 */
import type { DOC_TYPES } from "@/lib/clients/schema";
import { isIsoDate } from "@/lib/tax-rules/dates";

type DocType = (typeof DOC_TYPES)[number];

export const DOCUMENT_BUCKET = "client-documents";
export const MAX_DOCUMENT_BYTES = 25 * 1024 * 1024;

export const ALLOWED_DOCUMENT_TYPES: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.ms-excel": "xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "text/csv": "csv",
};

export function documentProblem(file: { size: number; type: string }): string | null {
  if (file.size === 0) return "The file is empty.";
  if (file.size > MAX_DOCUMENT_BYTES) return "Files can be up to 25 MB.";
  if (!ALLOWED_DOCUMENT_TYPES[file.type]) return "Upload a PDF, image, Word, Excel or CSV file.";
  return null;
}

export function expiryProblem(value: string | null | undefined): string | null {
  if (!value) return null;
  return isIsoDate(value) ? null : "Use a real expiry date.";
}

/** Documents always live under clients/<client id>/ in the bucket. */
export function isClientDocumentPath(path: string, clientId: string): boolean {
  return new RegExp(`^clients/${clientId}/[0-9a-f-]{36}\\.[a-z]{2,4}$`).test(path);
}

/** What a file is, from its name ("Trade Licence 2026.pdf"). The person sees it and can change it. Null: no idea. */
const NAME_HINTS: [RegExp, DocType][] = [
  [/cancel|liquidat/, "Other"],
  [/trade\s*licen[cs]e|\blicen[cs]e\b/, "Trade License"],
  [/emirates\s*id|\beid\b/, "Emirates ID"],
  [/passport/, "Passport"],
  [/\bmoa\b|memorandum/, "MOA"],
  [/\baoa\b|articles of assoc/, "AOA"],
  [/incorporation/, "Certificate of Incorporation"],
  [/(vat|tax|trn|ct)\b.*(certificate|cert)\b/, "Tax Registration Certificate"],
  [/financial statements?|\bfs\b|audit(ed)? report/, "Financial Statements"],
  [/bank statements?/, "Bank Statement"],
  [/power of attorney|\bpoa\b/, "Power of Attorney"],
  [/ejari|tenancy|lease/, "Lease Agreement / Ejari"],
  [/\bfta\b/, "FTA Correspondence"],
];
export function guessDocType(fileName: string): DocType | null {
  const name = words(fileName);
  return NAME_HINTS.find(([re]) => re.test(name))?.[1] ?? null;
}

/** "Board-Resolution_signed.PDF" → "board resolution signed" */
const words = (fileName: string) => fileName.replace(/\.[a-z0-9]{2,5}$/i, "").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[^A-Za-z0-9]+/g, " ").trim().toLowerCase();

/** The checklist line a file name is about: at least two words in common, and no other line as close. */
export function guessChecklistItem<T extends { id: string; label: string }>(fileName: string, items: T[]): T | null {
  const inName = new Set(words(fileName).split(" ").filter((w) => w.length > 2).map(stem));
  const scored = items
    .map((item) => ({ item, n: new Set(words(`${item.label}.x`).split(" ").map(stem).filter((w) => inName.has(w) && !COMMON.has(w))).size }))
    .filter((s) => s.n >= 2)
    .sort((a, b) => b.n - a.n);
  return scored[0] && scored[0].n > (scored[1]?.n ?? 0) ? scored[0].item : null;
}
const stem = (w: string) => w.replace(/s$/, "");
const COMMON = new Set(["the", "and", "for", "copy", "document", "applicable", "detail"]);

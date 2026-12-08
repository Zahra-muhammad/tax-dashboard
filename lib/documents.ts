/**
 * Client document rules. Files go straight from the browser to the PRIVATE
 * storage bucket using a one-time signed upload link created on the server
 * (so large scans never pass through the app server), then the server records
 * the document.
 */
import { isIsoDate } from "@/lib/tax-rules/dates";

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

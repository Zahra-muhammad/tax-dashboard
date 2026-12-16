"use client";

/**
 * Reads the expiry date printed in dropped PDFs, on this computer (pdf.js, like the calculator):
 * nothing is sent anywhere. Only the first pages are read; a scanned PDF or a photo has no text,
 * so its date stays empty for a person to type.
 */
import { expiryFromText, EXPIRING_TYPES, type DroppedDocument } from "@/lib/import/documents";

let loading: Promise<typeof import("pdfjs-dist/legacy/build/pdf.mjs")> | undefined;

/** pdf.js, with its worker code run on the page itself (as in lib/calculator/engine/pdftext.ts). */
function pdfjs() {
  loading ??= (async () => {
    const g = globalThis as { pdfjsWorker?: unknown };
    if (!g.pdfjsWorker) g.pdfjsWorker = await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
    return import("pdfjs-dist/legacy/build/pdf.mjs");
  })();
  return loading;
}

const isPdf = (file: File) => file.type === "application/pdf" || /\.pdf$/i.test(file.name);

/** The text of a PDF's first pages, or "" when it can't be read. */
async function pdfText(file: File, pages = 3): Promise<string> {
  try {
    const lib = await pdfjs();
    const doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false, useSystemFonts: false, verbosity: 0, disableFontFace: true }).promise;
    try {
      const out: string[] = [];
      for (let n = 1; n <= Math.min(doc.numPages, pages); n++) {
        const content = await (await doc.getPage(n)).getTextContent();
        out.push(content.items.map((i) => ("str" in i ? `${i.str}${i.hasEOL ? "\n" : " "}` : "")).join(""));
      }
      return out.join("\n");
    } finally {
      await doc.destroy();
    }
  } catch {
    return ""; // a damaged or protected PDF: its date is simply not filled in
  }
}

/**
 * The printed expiry date of each dropped PDF that is a document with one (by its type now), or null.
 * Two at a time, so a big folder doesn't freeze the page.
 */
export async function readExpiryDates(docs: readonly DroppedDocument[], files: ReadonlyMap<string, File>): Promise<Map<string, string | null>> {
  const found = new Map<string, string | null>();
  const queue = docs.filter((d) => EXPIRING_TYPES.includes(d.type) && files.get(d.id) && isPdf(files.get(d.id) as File));
  await Promise.all(
    Array.from({ length: 2 }, async () => {
      for (let d = queue.shift(); d; d = queue.shift()) found.set(d.id, expiryFromText(await pdfText(files.get(d.id) as File), d.type));
    }),
  );
  return found;
}

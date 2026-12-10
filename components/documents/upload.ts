"use client";

import { prepareDocumentUpload, recordDocument } from "@/app/(app)/documents/actions";
import type { DOC_TYPES } from "@/lib/clients/schema";
import { DOCUMENT_BUCKET, documentProblem } from "@/lib/documents";
import { createBrowserSupabase } from "@/lib/supabase/browser";

export interface UploadMeta {
  clientId: string;
  docType: (typeof DOC_TYPES)[number];
  expiryDate?: string | null;
  taskId?: string | null;
  checklistId?: string | null;
  /** false: keep the file only, don't tick a checklist line */
  tick?: boolean;
}

/** Uploads one file straight to private storage, then records it. */
export async function uploadDocument(file: File, meta: UploadMeta): Promise<{ error: string } | { id: string; ticked: string[] }> {
  const problem = documentProblem(file);
  if (problem) return { error: problem };
  const prepared = await prepareDocumentUpload({ clientId: meta.clientId, fileName: file.name, mimeType: file.type, size: file.size });
  if ("error" in prepared) return { error: prepared.error };
  const supabase = createBrowserSupabase();
  const { error } = await supabase.storage.from(DOCUMENT_BUCKET).uploadToSignedUrl(prepared.path, prepared.token, file, {
    contentType: file.type,
  });
  if (error) return { error: "The upload failed. Please try again." };
  const recorded = await recordDocument({
    clientId: meta.clientId,
    taskId: meta.taskId ?? null,
    checklistId: meta.checklistId ?? null,
    path: prepared.path,
    docType: meta.docType,
    fileName: file.name.slice(0, 200),
    mimeType: file.type,
    size: file.size,
    expiryDate: meta.expiryDate || null,
    tick: meta.tick,
  });
  return "error" in recorded ? { error: recorded.error } : { id: recorded.id, ticked: recorded.ticked };
}

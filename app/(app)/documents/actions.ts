"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { DOC_TYPES } from "@/lib/clients/schema";
import { getCurrentUser } from "@/lib/auth/session";
import { ALLOWED_DOCUMENT_TYPES, DOCUMENT_BUCKET, documentProblem, expiryProblem, isClientDocumentPath } from "@/lib/documents";
import { friendlyError, logError } from "@/lib/log-error";
import { emailNotificationsSoon } from "@/lib/notifications/deliver";
import { createClient } from "@/lib/supabase/server";
import { thankIfComplete } from "@/lib/tasks/received";

const prepareSchema = z.object({
  clientId: z.uuid(),
  fileName: z.string().min(1).max(200),
  mimeType: z.string(),
  size: z.number().int().nonnegative(),
});

/** Step 1: a one-time link the browser uses to upload the file to private storage. */
export async function prepareDocumentUpload(input: z.infer<typeof prepareSchema>): Promise<{ path: string; token: string } | { error: string }> {
  await getCurrentUser();
  const parsed = prepareSchema.safeParse(input);
  if (!parsed.success) return { error: "That file can't be uploaded." };
  const problem = documentProblem({ size: parsed.data.size, type: parsed.data.mimeType });
  if (problem) return { error: problem };
  const supabase = await createClient();
  const { data: client } = await supabase.from("clients").select("id").eq("id", parsed.data.clientId).maybeSingle();
  if (!client) return { error: "Client not found." };
  const path = `clients/${parsed.data.clientId}/${randomUUID()}.${ALLOWED_DOCUMENT_TYPES[parsed.data.mimeType]}`;
  const { data, error } = await supabase.storage.from(DOCUMENT_BUCKET).createSignedUploadUrl(path);
  if (error || !data) {
    logError(error, { where: "signed upload url" });
    return { error: "The upload couldn't start. Please try again." };
  }
  return { path: data.path, token: data.token };
}

const recordSchema = z.object({
  clientId: z.uuid(),
  taskId: z.uuid().nullable().optional(),
  checklistId: z.uuid().nullable().optional(),
  path: z.string(),
  docType: z.enum(DOC_TYPES),
  fileName: z.string().min(1).max(200),
  mimeType: z.string(),
  size: z.number().int().nonnegative(),
  expiryDate: z.string().nullable().optional(),
  /** false: just keep the file (the calculator's trial balances and ledgers) */
  tick: z.boolean().optional(),
});

/**
 * Step 2: after the browser uploaded the file, record it and tick the checklist line it answers:
 * the one chosen by hand, else the one its document type answers on the client's open work
 * (worked out in the database, tick_checklist_for_document). `ticked` says which, for the message.
 */
export async function recordDocument(input: z.infer<typeof recordSchema>): Promise<{ ok: true; id: string; ticked: string[] } | { error: string }> {
  await getCurrentUser();
  const parsed = recordSchema.safeParse(input);
  if (!parsed.success) return { error: "Choose a document type." };
  const d = parsed.data;
  if (!isClientDocumentPath(d.path, d.clientId)) return { error: "That upload doesn't belong to this client." };
  const problem = documentProblem({ size: d.size, type: d.mimeType }) ?? expiryProblem(d.expiryDate);
  if (problem) return { error: problem };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("client_documents")
    .insert({
      client_id: d.clientId,
      task_id: d.taskId ?? null,
      doc_type: d.docType,
      file_path: d.path,
      file_name: d.fileName,
      mime_type: d.mimeType,
      size_bytes: d.size,
      expiry_date: d.expiryDate || null,
    })
    .select("id")
    .single();
  if (error || !data) return { error: friendlyError(error) };

  const ticked: { taskId: string | null; label: string | null }[] = [];
  if (d.checklistId) {
    const { error: tickError } = await supabase
      .from("task_checklist")
      .update({ received: true, received_at: new Date().toISOString(), document_id: data.id })
      .eq("id", d.checklistId);
    if (tickError) {
      revalidatePath(`/clients/${d.clientId}`);
      return { error: `The file is saved, but the checklist item wasn't ticked. ${friendlyError(tickError)}` };
    }
    ticked.push({ taskId: d.taskId ?? null, label: null });
  } else if (d.tick !== false) {
    const { data: found, error: tickError } = await supabase.rpc("tick_checklist_for_document", { p_document_id: data.id });
    // the file is saved either way: the line can still be ticked by hand
    if (tickError) logError(tickError, { where: "tick the checklist after an upload" });
    for (const r of (found ?? []) as { item_task_id: string; item_label: string }[]) ticked.push({ taskId: r.item_task_id, label: r.item_label });
  }
  if (ticked.length) {
    emailNotificationsSoon();
    for (const id of new Set(ticked.map((t) => t.taskId))) if (id) await thankIfComplete(supabase, id);
  }
  if (d.taskId) {
    await supabase.from("tasks").update({ last_update_at: new Date().toISOString() }).eq("id", d.taskId);
    revalidatePath(`/tasks/${d.taskId}`);
  }
  revalidatePath(`/clients/${d.clientId}`);
  return { ok: true, id: String(data.id), ticked: [...new Set(ticked.flatMap((t) => (t.label ? [t.label] : [])))] };
}

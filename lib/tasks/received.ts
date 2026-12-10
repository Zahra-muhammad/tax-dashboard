import "server-only";
import { queueClientEmail } from "@/lib/email/queue";
import type { createClient } from "@/lib/supabase/server";

/** Everything required is in: thank the client, once per task (by hand or ticked by an upload). */
export async function thankIfComplete(supabase: Awaited<ReturnType<typeof createClient>>, taskId: string): Promise<void> {
  const { count, error } = await supabase
    .from("task_checklist")
    .select("id", { count: "exact", head: true })
    .eq("task_id", taskId)
    .eq("required", true)
    .eq("received", false)
    .is("archived_at", null);
  if (error || (count ?? 0) > 0) return;
  const { data: t } = await supabase.from("tasks").select("client_id, period_label, service:services!tasks_service_id_fkey(short_name)").eq("id", taskId).single();
  if (!t) return;
  await queueClientEmail(supabase, {
    templateKey: "documents_received",
    clientId: String(t.client_id),
    taskId,
    vars: { service_name: (t.service as unknown as { short_name: string }).short_name, period_label: t.period_label ?? "" },
    dedupeKey: `documents_received:${taskId}`,
  });
}

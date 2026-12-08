"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { userFor } from "@/lib/auth/session";
import { friendlyError } from "@/lib/log-error";
import { createClient } from "@/lib/supabase/server";

export interface ReassignState {
  ok?: boolean;
  error?: string;
  message?: string;
}

const schema = z.object({
  taskIds: z.array(z.uuid()).min(1, "Choose at least one task.").max(500),
  assigneeId: z.uuid({ error: "Choose who should take the work." }),
  note: z.string().trim().max(500).optional(),
});

/** Reassigns one or many tasks in one go (Head and Admin). Each task's history records it. */
export async function reassignTasksAction(input: { taskIds: string[]; assigneeId: string; note?: string }): Promise<ReassignState> {
  const { allowed } = await userFor("team");
  if (!allowed) return { error: "Only the Head of department or an Admin can reassign work." };
  const p = schema.safeParse(input);
  if (!p.success) return { error: z.flattenError(p.error).fieldErrors.taskIds?.[0] ?? z.flattenError(p.error).fieldErrors.assigneeId?.[0] ?? "Check the form." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("reassign_tasks", { p_task_ids: p.data.taskIds, p_assignee: p.data.assigneeId, p_note: p.data.note || null });
  if (error) return { error: friendlyError(error) };
  revalidatePath("/team");
  revalidatePath("/tasks");
  const n = Number(data ?? 0);
  return { ok: true, message: n === 0 ? "Those tasks were already with that person." : `${n} task${n === 1 ? "" : "s"} reassigned. Each task’s History shows the change.` };
}

"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { userFor } from "@/lib/auth/session";
import { filterContext, loadTaskRows } from "@/lib/data/tasks";
import { loadPeople } from "@/lib/data/team";
import { friendlyError, logError } from "@/lib/log-error";
import { emailNotificationsSoon } from "@/lib/notifications/deliver";
import { createClient } from "@/lib/supabase/server";
import { dubaiToday, isIsoDate } from "@/lib/tax-rules/dates";
import { assignPeople, PRIORITIES, type AssignPerson } from "@/lib/team/assign";

const NOT_ALLOWED = "Only the Head of department or an Admin can assign work.";

/** Everyone who can take work, with how much they have now (for the Assign window). Head and Admin. */
export async function assignPeopleAction(): Promise<{ people: AssignPerson[]; today: string } | { error: string }> {
  const { allowed } = await userFor("team");
  if (!allowed) return { error: NOT_ALLOWED };
  try {
    const supabase = await createClient();
    const [rows, people, ctx] = await Promise.all([loadTaskRows(supabase), loadPeople(supabase), filterContext(supabase)]);
    return { people: assignPeople(rows, people, ctx), today: ctx.today };
  } catch (error) {
    logError(error, { where: "load workload for assigning" });
    return { error: "The team's work couldn't be loaded. Please try again." };
  }
}

export interface AssignState {
  ok?: boolean;
  error?: string;
  message?: string;
}

const schema = z.object({
  taskIds: z.array(z.uuid()).min(1, "Choose at least one task.").max(500, "Assign at most 500 tasks at a time."),
  assigneeId: z.uuid("Choose who should take the work."),
  /** undefined = leave each task's own date; null = take the date off */
  dueOn: z.string().refine(isIsoDate, "Use a real date.").refine((d) => d >= dubaiToday(), "The finish-by date can't be in the past.").nullable().optional(),
  /** undefined = leave each task's own priority */
  priority: z.enum(PRIORITIES).optional(),
  note: z.string().trim().max(500, "Keep the note under 500 characters.").optional(),
});
export type AssignInput = z.input<typeof schema>;

/**
 * Gives one or many tasks to a person, with a finish-by date, a priority and a note. The database
 * function checks the role again, writes each task's history and tells the person once.
 */
export async function assignTasksAction(input: AssignInput): Promise<AssignState> {
  const { allowed } = await userFor("team");
  if (!allowed) return { error: NOT_ALLOWED };
  const p = schema.safeParse(input);
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Check the form." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("assign_tasks", {
    p_task_ids: p.data.taskIds,
    p_assignee: p.data.assigneeId,
    p_due_on: p.data.dueOn ?? null,
    p_clear_due: p.data.dueOn === null,
    p_priority: p.data.priority ?? null,
    p_note: p.data.note || null,
  });
  if (error) return { error: friendlyError(error) };
  emailNotificationsSoon();
  for (const path of ["/team", "/tasks", "/my-work", "/dashboard"]) revalidatePath(path);
  const n = Number(data ?? 0);
  return { ok: true, message: n === 0 ? "Nothing changed: that person already has this work." : `${n} ${n === 1 ? "task" : "tasks"} assigned. The person has an update, and each task’s History shows it.` };
}

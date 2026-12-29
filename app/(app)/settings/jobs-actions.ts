"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireArea } from "@/lib/auth/session";
import type { JobResult } from "@/lib/jobs/daily";
import { runJobsNow, runTaskNoticesNow } from "@/lib/jobs/run";
import { logError } from "@/lib/log-error";
import { emailNotificationsSoon } from "@/lib/notifications/deliver";
import { dubaiToday, isIsoDate, isoDate } from "@/lib/tax-rules/dates";

export interface RunJobsState {
  error?: string;
  results?: JobResult[];
}

/** Admin: run the daily job and the 08:00 notices now, optionally "as if" it were another date. */
export async function runJobsAction(_prev: RunJobsState, formData: FormData): Promise<RunJobsState> {
  await requireArea("settings-admin");
  // empty = today; otherwise a real date ("as if" it were that day)
  const parsed = z
    .preprocess((v) => (typeof v === "string" ? v.trim() : ""), z.union([z.literal(""), z.string().refine(isIsoDate)]))
    .safeParse(formData.get("run_date"));
  if (!parsed.success) return { error: "Use a real date." };
  const raw = parsed.data;
  try {
    const day = raw ? isoDate(raw) : dubaiToday();
    const results = [...(await runJobsNow(day)), ...(await runTaskNoticesNow(day))];
    emailNotificationsSoon();
    revalidatePath("/settings/jobs");
    return { results };
  } catch (error) {
    logError(error, { where: "run jobs action" });
    return { error: error instanceof Error ? error.message : "The job failed." };
  }
}

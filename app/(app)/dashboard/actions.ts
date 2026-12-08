"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";

/** Marks every update in my feed as read (personal and broadcast ones). */
export async function markAllReadAction(): Promise<void> {
  const user = await getCurrentUser();
  const supabase = await createClient();
  await supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("user_id", user.id).is("read_at", null);
  const { data: broadcast } = await supabase.from("notifications").select("id").is("user_id", null).is("archived_at", null).order("created_at", { ascending: false }).limit(200);
  if (broadcast?.length) {
    await supabase
      .from("notification_reads")
      .upsert(broadcast.map((b) => ({ notification_id: b.id, user_id: user.id })), { onConflict: "notification_id,user_id", ignoreDuplicates: true });
  }
  revalidatePath("/dashboard");
}

/** Turns my optional daily summary email on or off. */
export async function toggleDailySummaryAction(formData: FormData): Promise<void> {
  const user = await getCurrentUser();
  const on = z.enum(["true", "false"]).parse(formData.get("on")) === "true";
  const supabase = await createClient();
  const { error } = await supabase.from("profiles").update({ daily_summary_email: on }).eq("id", user.id);
  if (error) throw error;
  revalidatePath("/account");
}

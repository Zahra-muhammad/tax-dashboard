"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { friendlyError, logError } from "@/lib/log-error";
import { DELIVERIES, TYPE_KEYS } from "@/lib/notifications/types";
import { createClient } from "@/lib/supabase/server";

/** Marks everything in my notifications as read (mine, and the ones for everyone). */
export async function markAllReadAction(): Promise<void> {
  await getCurrentUser();
  const supabase = await createClient();
  const { error } = await supabase.rpc("mark_notifications_read", { p_ids: null });
  if (error) throw error;
  revalidatePath("/dashboard");
  revalidatePath("/notifications");
}

export interface SettingsState {
  ok?: boolean;
  error?: string;
}

const settingsSchema = z.record(z.enum(TYPE_KEYS), z.enum(DELIVERIES));

/** My own choice for each type of notification, and my email switch. The database lets a person change only their own. */
export async function saveNotificationSettingsAction(_prev: SettingsState, formData: FormData): Promise<SettingsState> {
  const user = await getCurrentUser();
  const parsed = settingsSchema.safeParse(Object.fromEntries(TYPE_KEYS.map((t) => [t, formData.get(t)])));
  if (!parsed.success) return { error: "Choose one option for every row." };
  const supabase = await createClient();
  const { error } = await supabase
    .from("notification_settings")
    .upsert(TYPE_KEYS.map((type) => ({ user_id: user.id, type, delivery: parsed.data[type] })), { onConflict: "user_id,type" });
  if (error) {
    logError(error, { where: "notification settings" });
    return { error: friendlyError(error) };
  }
  const emailMe = z.literal("on").safeParse(formData.get("email_me")).success;
  const switched = await supabase.rpc("set_my_email_notifications", { p_on: emailMe });
  if (switched.error) {
    logError(switched.error, { where: "notification settings: email switch" });
    return { error: friendlyError(switched.error) };
  }
  revalidatePath("/account");
  return { ok: true };
}

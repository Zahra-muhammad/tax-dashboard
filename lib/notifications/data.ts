import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { logError } from "@/lib/log-error";
import { countsSchema, NO_COUNTS, notificationSchema, type NotificationCounts, type NotificationItem, type ShowFilter } from "./types";

/** My notifications, newest first. Throws if the read failed: that must never look like "nothing new". */
export async function loadNotifications(supabase: SupabaseClient, show: ShowFilter, limit: number): Promise<NotificationItem[]> {
  const { data, error } = await supabase.rpc("my_notifications", { p_show: show, p_limit: limit });
  if (error) throw error;
  return z.array(notificationSchema).parse(data);
}

/** How many are unread: in total, and behind each filter. */
export async function loadNotificationCounts(supabase: SupabaseClient): Promise<NotificationCounts> {
  const { data, error } = await supabase.rpc("my_notification_counts");
  if (error) throw error;
  return countsSchema.parse(data);
}

/**
 * The number on the bell, for the menu that is on every page: if it can't be read the problem
 * goes to the log and the bell shows no number, so the page itself still opens.
 */
export async function bellCount(supabase: SupabaseClient): Promise<number> {
  try {
    return (await loadNotificationCounts(supabase)).unread;
  } catch (error) {
    logError(error, { where: "notification count" });
    return NO_COUNTS.unread;
  }
}

/**
 * The tasks a summary notice is about ("You've been assigned 12 tasks"), for the task list it
 * opens (/tasks?batch=<id>). Only my own notices can be read (the database's row rules), so
 * anything else is null, like a wrong id.
 */
export async function loadTaskBatch(supabase: SupabaseClient, id: unknown): Promise<{ title: string; ids: Set<string> } | null> {
  const parsed = z.uuid().safeParse(id);
  if (!parsed.success) return null;
  const { data, error } = await supabase.from("notifications").select("title, task_ids").eq("id", parsed.data).maybeSingle();
  if (error) throw error;
  const row = z.object({ title: z.string(), task_ids: z.array(z.uuid()).nullable() }).nullable().parse(data);
  return row?.task_ids ? { title: row.title, ids: new Set(row.task_ids) } : null;
}

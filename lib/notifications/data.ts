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

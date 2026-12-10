/**
 * Notifications: what they are about, the filters on the Notifications page and how a person
 * wants to hear about each one. Pure; safe in the browser.
 *
 * The database works out the same type and filter for every entry (notification_type() and
 * notification_group() in 20261210000200_notifications.sql); tests/db/notifications.test.ts
 * checks that both lists are the same.
 */
import { z } from "zod";
import type { Role } from "@/lib/auth/permissions";

export const NOTIFICATION_TYPES = [
  { type: "assigned", label: "Work assigned to me", help: "New tasks, work moved to you, and the next period of your repeating returns." },
  { type: "deadline", label: "Deadlines coming up", help: "14, 7 and 1 days before a legal deadline, licence and retainer renewals, FTA follow-ups." },
  { type: "overdue", label: "Overdue and escalations", help: "Your overdue work and tasks without an update. The Head of department gets the whole team’s: overdue, past the expected time, client not responding, invoices 30 days late." },
  { type: "documents", label: "Client documents received", help: "A document on your task’s checklist has come in." },
  { type: "approval", label: "Approvals", help: "Something waits for your approval, or yours was approved or sent back." },
  { type: "proposal", label: "Proposals answered", help: "A client accepted or rejected a proposal, or it expired." },
  { type: "rule", label: "Tax rules changed", help: "A new version of a tax rule, or the tax team confirmed one." },
  { type: "import", label: "Imports finished", help: "A client import is done: how many were added and what wasn’t saved." },
  { type: "other", label: "Progress and other updates", help: "Stage changes on your work, and the repeating tasks the daily job created." },
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number]["type"];
export const TYPE_KEYS = NOTIFICATION_TYPES.map((t) => t.type) as [NotificationType, ...NotificationType[]];

export const DELIVERIES = ["off", "app", "daily", "instant"] as const;
export type Delivery = (typeof DELIVERIES)[number];
export const DELIVERY_LABELS: Record<Delivery, string> = {
  off: "Off",
  app: "In the app only",
  daily: "In the app + daily summary email",
  instant: "In the app + email straight away",
};

/** The filters on the Notifications page, in the brief's order. */
export const SHOW_FILTERS = [
  { key: "all", label: "All" },
  { key: "unread", label: "Unread" },
  { key: "assigned", label: "Assigned to me" },
  { key: "deadlines", label: "Deadlines" },
  { key: "clients", label: "Client replies" },
  { key: "approvals", label: "Approvals" },
  { key: "system", label: "System" },
] as const;
export type ShowFilter = (typeof SHOW_FILTERS)[number]["key"];

export function isShowFilter(v: unknown): v is ShowFilter {
  return SHOW_FILTERS.some((f) => f.key === v);
}

/** Which filter each type is under (all and unread hold everything). */
export const TYPE_FILTER: Record<NotificationType, Exclude<ShowFilter, "all" | "unread">> = {
  assigned: "assigned",
  deadline: "deadlines",
  overdue: "deadlines",
  documents: "clients",
  proposal: "clients",
  approval: "approvals",
  rule: "system",
  import: "system",
  other: "system",
};

export const notificationSchema = z.object({
  id: z.uuid(),
  kind: z.string(),
  type: z.enum(TYPE_KEYS),
  title: z.string(),
  body: z.string().nullable(),
  link: z.string().nullable(),
  created_at: z.string(),
  unread: z.boolean(),
});
export type NotificationItem = z.infer<typeof notificationSchema>;

const n = z.coerce.number().int().min(0).catch(0);
export const countsSchema = z.object({ unread: n, assigned: n, deadlines: n, clients: n, approvals: n, system: n });
export type NotificationCounts = z.infer<typeof countsSchema>;
export const NO_COUNTS: NotificationCounts = { unread: 0, assigned: 0, deadlines: 0, clients: 0, approvals: 0, system: 0 };

/**
 * The page a notification opens. Only pages inside the app, and only ones the person may open:
 * Settings (tax rules) is for the Admin and the Head, so for Staff a rule change is just news.
 */
export function openLink(link: string | null, role: Role): string | null {
  if (!link || !link.startsWith("/") || link.startsWith("//")) return null;
  if (role === "staff" && (link === "/settings" || link.startsWith("/settings/"))) return null;
  return link;
}

/** "99+" keeps the badge small. */
export function badgeText(unread: number): string {
  return unread > 99 ? "99+" : String(unread);
}

/**
 * Notifications: what they are about, the filters on the Notifications page and how a person
 * wants to hear about each one. Pure; safe in the browser.
 *
 * The database works out the same type and filter for every entry (notification_type() and
 * notification_group(), last changed in 20261229000200_task_notifications.sql);
 * tests/db/notifications.test.ts checks that both lists are the same.
 */
import { z } from "zod";
import type { Role } from "@/lib/auth/permissions";

export const NOTIFICATION_TYPES = [
  { type: "assigned", label: "Work assigned to me", help: "New tasks, work moved to you, and the next period of your repeating returns." },
  { type: "deadline", label: "Due soon", help: "Due within 2 days (your finish-by date, or the legal deadline), 14 and 7 days before a legal deadline, licence and retainer renewals, FTA follow-ups." },
  { type: "overdue", label: "Overdue and escalations", help: "Your overdue work, work you assigned that is overdue, and tasks without an update. The Head of department also gets missed legal deadlines, work past the expected time, clients not responding and invoices 30 days late." },
  { type: "documents", label: "Client documents received", help: "A document on your task’s checklist has come in." },
  { type: "approval", label: "Approvals", help: "Something waits for your approval, or yours was approved or sent back." },
  { type: "proposal", label: "Proposals answered", help: "A client accepted or rejected a proposal, or it expired." },
  { type: "rule", label: "Tax rules changed", help: "A new version of a tax rule, or the tax team confirmed one." },
  { type: "import", label: "Imports finished", help: "A client import is done: how many were added and what wasn’t saved." },
  { type: "other", label: "Progress and other updates", help: "Stage changes on your work, and the repeating tasks the daily job created." },
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number]["type"];
export const TYPE_KEYS = NOTIFICATION_TYPES.map((t) => t.type) as [NotificationType, ...NotificationType[]];

/**
 * Every kind of notification and its type. The same list is notification_type() in the database
 * (tests/db/notifications.test.ts compares them). A new kind = one line here and one there.
 */
export const NOTIFICATION_KINDS: Record<string, NotificationType> = {
  assigned: "assigned",
  task_assigned: "assigned",
  tasks_assigned: "assigned",
  new_repeating_task: "assigned",
  internal_reminder: "assigned",
  deadline_soon: "deadline",
  task_due_soon: "deadline",
  licence_renewal: "deadline",
  retainer_renewal: "deadline",
  fta_follow_up: "deadline",
  overdue: "overdue",
  task_overdue: "overdue",
  past_expected: "overdue",
  no_update: "overdue",
  client_not_responding: "overdue",
  invoice_overdue: "overdue",
  documents_received: "documents",
  approval_needed: "approval",
  approved: "approval",
  sent_back: "approval",
  proposal_accepted: "proposal",
  proposal_rejected: "proposal",
  proposal_expired: "proposal",
  rule_change: "rule",
  rule_confirmed: "rule",
  import_finished: "import",
};

/** Per type: kept in the app, or not at all. Email is one switch per person ("Also email me my notifications"). */
export const DELIVERIES = ["off", "app"] as const;
export type Delivery = (typeof DELIVERIES)[number];
export const DELIVERY_LABELS: Record<Delivery, string> = {
  off: "Off",
  app: "In the app",
};

/** The filters on the Notifications page, in the brief's order. */
export const SHOW_FILTERS = [
  { key: "all", label: "All" },
  { key: "unread", label: "Unread" },
  { key: "assigned", label: "Assigned to me" },
  { key: "due_soon", label: "Due soon" },
  { key: "overdue", label: "Overdue" },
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
  deadline: "due_soon",
  overdue: "overdue",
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
export const countsSchema = z.object({ unread: n, assigned: n, due_soon: n, overdue: n, clients: n, approvals: n, system: n });
export type NotificationCounts = z.infer<typeof countsSchema>;
export const NO_COUNTS: NotificationCounts = { unread: 0, assigned: 0, due_soon: 0, overdue: 0, clients: 0, approvals: 0, system: 0 };

/**
 * The page a notification opens. Only pages inside the app, and only ones the person may open:
 * Settings (tax rules) is for the Admin and the Head, so for Staff a rule change is just news.
 */
export function openLink(link: string | null, role: Role): string | null {
  if (!link || !link.startsWith("/") || link.startsWith("//")) return null;
  if (role === "staff" && (link === "/settings" || link.startsWith("/settings/"))) return null;
  return link;
}

/** "9+" keeps the badge small. */
export function badgeText(unread: number): string {
  return unread > 9 ? "9+" : String(unread);
}

/** How many the bell's list shows. */
export const BELL_LIMIT = 15;

/** "just now", "5m ago", "2h ago", "3d ago", then the date: how long ago, for the bell. */
export function agoLabel(timestamp: string, nowMs: number): string {
  const minutes = Math.floor((nowMs - Date.parse(timestamp)) / 60_000);
  if (!Number.isFinite(minutes) || minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  const d = new Date(timestamp);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  // the date in Dubai (UTC+4, no daylight saving)
  const dubai = new Date(d.getTime() + 4 * 3600_000);
  return `${dubai.getUTCDate()} ${months[dubai.getUTCMonth()]} ${dubai.getUTCFullYear()}`;
}

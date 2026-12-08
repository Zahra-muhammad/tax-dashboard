import type { EventKind } from "@/lib/calendar";

/**
 * Calendar colours (brief + design): government deadlines red, client items blue,
 * internal reviews green (the design's teal), reminders grey. Used by the
 * Calendar page and the dashboard's mini calendar, so they always match.
 */
export const EVENT_KIND: Record<EventKind, { label: string; dot: string; chip: string }> = {
  government: { label: "Government", dot: "bg-red-solid", chip: "bg-red-bg text-red-fg" },
  client: { label: "Client", dot: "bg-blue-fg", chip: "bg-blue-bg text-blue-fg" },
  internal: { label: "Internal review", dot: "bg-teal", chip: "bg-green-bg text-green-fg" },
  reminder: { label: "Reminder", dot: "bg-grey-solid", chip: "bg-grey-bg text-grey-fg" },
};

/** Task statuses that still need work (used by My Work and the sidebar count). */
export const OPEN_TASK_STATUSES = ["open", "waiting_on_client", "with_fta"] as const;

/**
 * A checklist is ticked by the person the work is assigned to (or the Head and the Admin);
 * everybody else sees it. Nobody has the work yet: anyone can. The same rule is in the
 * database (can_change_checklist), which has the last word.
 */
export function canChangeChecklist(user: { id: string; role: string }, assigneeId: string | null): boolean {
  return user.role !== "staff" || assigneeId === null || assigneeId === user.id;
}

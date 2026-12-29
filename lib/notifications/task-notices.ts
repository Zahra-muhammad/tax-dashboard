/**
 * "Due soon" and "Overdue" notices for a task: who hears what, and when. Pure: the 08:00 job
 * (lib/jobs/task-notices.ts) reads the tasks and writes what this returns.
 *
 * Two dates can matter on a task:
 *   - the FINISH-BY date: FinApt's own date, set by the Head when the work is assigned;
 *   - the LEGAL DEADLINE: the FTA's date (penalties if missed).
 * The finish-by date counts when there is one, otherwise the legal deadline. The legal deadline
 * still speaks up once the finish-by date has passed (or if the finish-by date is after it):
 * the law doesn't move because our own date did.
 *
 * Each notice has a key (task, kind, which date, the date, the person), so it happens once.
 * When a date changes, the key changes, and the notices can come again for the new date.
 * All dates are Dubai calendar days.
 */
import { addDays, daysBetween, formatDate, type IsoDate } from "../tax-rules/dates";

/** "Due soon" = due today, tomorrow or the day after. */
export const DUE_SOON_DAYS = 2;

export type DateKind = "finish_by" | "legal";
export const DATE_KIND_LABEL: Record<DateKind, string> = { finish_by: "finish-by", legal: "legal deadline" };

export interface NoticeTask {
  id: string;
  /** "CT Return FY 2025" (taskNoticeName) */
  name: string;
  client: string;
  assigneeId: string | null;
  /** the client's account owner: told while nobody has the task yet */
  ownerId: string | null;
  assignedBy: string | null;
  finishBy: IsoDate | null;
  legal: IsoDate | null;
}

export interface TaskNotice {
  recipient: string;
  kind: "task_due_soon" | "task_overdue";
  taskId: string;
  title: string;
  link: string;
  dedupeKey: string;
}

/** "CT Return FY 2025": the same as task_notice_name() in the database. */
export function taskNoticeName(shortName: string, periodLabel: string | null): string {
  const period = periodLabel?.trim();
  return period ? `${shortName} ${period}` : shortName;
}

/** "in 5 days", "tomorrow", "today" */
function inDays(n: number): string {
  if (n === 0) return "today";
  if (n === 1) return "tomorrow";
  return `in ${n} days`;
}

/**
 * The notices one task gets today. `heads`: the active Heads of department (they hear about a
 * missed legal deadline, as before). `active`: who can still log in (nobody else is told).
 */
export function taskNotices(task: NoticeTask, today: IsoDate, opts: { heads: readonly string[]; active: ReadonlySet<string> }): TaskNotice[] {
  const person = task.assigneeId ?? task.ownerId;
  const out: TaskNotice[] = [];
  const add = (who: (string | null)[], kind: TaskNotice["kind"], which: DateKind, date: IsoDate, title: string) => {
    for (const recipient of new Set(who.filter((w): w is string => w !== null && opts.active.has(w)))) {
      out.push({ recipient, kind, taskId: task.id, title, link: `/tasks/${task.id}`, dedupeKey: `${kind}:${task.id}:${which}:${date}:${recipient}` });
    }
  };
  const what = `${task.name} – ${task.client}`;
  const soon = (date: IsoDate) => date >= today && date <= addDays(today, DUE_SOON_DAYS);

  const f = task.finishBy;
  const l = task.legal;
  if (f) {
    if (soon(f)) add([person], "task_due_soon", "finish_by", f, `Due soon (finish-by): ${what}, due ${formatDate(f)}`);
    if (f < today) {
      const ahead = l !== null && l >= today ? ` – legal deadline ${inDays(daysBetween(today, l))}` : "";
      add([person, task.assignedBy], "task_overdue", "finish_by", f, `Overdue (finish-by): ${what}, was due ${formatDate(f)}${ahead}`);
    }
  }
  // the legal deadline speaks up unless the finish-by date is still ahead of us and comes first
  const finishByFirst = f !== null && f >= today && (l === null || f <= l);
  if (l && !finishByFirst) {
    if (soon(l)) add([person], "task_due_soon", "legal", l, `Due soon (legal deadline): ${what}, due ${formatDate(l)}`);
    if (l < today) add([person, task.assignedBy, ...opts.heads], "task_overdue", "legal", l, `Overdue (legal deadline): ${what}, was due ${formatDate(l)}`);
  }
  return out;
}

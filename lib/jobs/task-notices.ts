/**
 * The 08:00 job (Dubai): "Due soon" and "Overdue" notices for open tasks
 * (/api/cron/notifications, see vercel.json). Who hears what is in
 * lib/notifications/task-notices.ts; this reads the tasks and writes the notices.
 *
 * Runs as the limited finapt_jobs role, like the daily job. Safe to run twice: one job_runs
 * row per day, and every notice has a unique key (a second run writes nothing).
 * Finished work (done, closed, skipped or filed) gets nothing.
 */
import type { SqlClient } from "../db/sql";
import { DUE_SOON_DAYS, taskNoticeName, taskNotices } from "../notifications/task-notices";
import { addDays, isoDate } from "../tax-rules/dates";
import type { JobContext } from "./context";
import type { JobFn } from "./daily";

interface Row {
  id: string;
  short_name: string;
  period_label: string | null;
  legal_name: string;
  assignee_id: string | null;
  owner_id: string | null;
  assigned_by: string | null;
  due_on: string | null;
  legal_deadline: string | null;
  told_overdue: boolean;
  told_tomorrow: boolean;
}

export const taskNoticesJob: JobFn = async (sql: SqlClient, ctx: JobContext, runDate) => {
  const horizon = addDays(runDate, DUE_SOON_DAYS);
  const tasks = await sql.query<Row>(
    `select t.id, s.short_name, t.period_label, c.legal_name, t.assignee_id, c.owner_id, t.assigned_by,
            t.due_on::text, t.legal_deadline::text,
            -- the daily job's notices from before this one (so nobody hears it twice on the switch-over)
            exists (select 1 from public.reminders r where r.dedupe_key = 'head_overdue:' || t.id || ':' || t.legal_deadline) as told_overdue,
            exists (select 1 from public.reminders r where r.dedupe_key = 'staff_deadline:' || t.id || ':' || t.legal_deadline || ':1') as told_tomorrow
     from public.tasks t
     join public.services s on s.id = t.service_id
     join public.clients c on c.id = t.client_id
     where t.archived_at is null and c.archived_at is null
       and t.status not in ('done', 'closed', 'skipped') and t.filed_at is null
       and (t.due_on <= $1::date or t.legal_deadline <= $1::date)`,
    [horizon],
  );
  const active = new Set((await sql.query<{ id: string }>(`select id from public.profiles where active and archived_at is null`)).rows.map((p) => p.id));

  const out = { due_soon: 0, overdue: 0 };
  for (const t of tasks.rows) {
    const notices = taskNotices(
      {
        id: t.id,
        name: taskNoticeName(t.short_name, t.period_label),
        client: t.legal_name,
        assigneeId: t.assignee_id,
        ownerId: t.owner_id,
        assignedBy: t.assigned_by,
        finishBy: t.due_on ? isoDate(t.due_on) : null,
        legal: t.legal_deadline ? isoDate(t.legal_deadline) : null,
      },
      runDate,
      { heads: ctx.heads, active },
    ).filter((n) => {
      // already told by the daily job before the switch-over (the same deadline)
      const legal = n.dedupeKey.includes(":legal:");
      if (legal && n.kind === "task_overdue" && t.told_overdue) return false;
      if (legal && n.kind === "task_due_soon" && t.told_tomorrow) return false;
      return true;
    });
    for (const n of notices) {
      const res = await sql.query<{ id: string }>(
        `insert into public.notifications (user_id, kind, task_id, title, link, dedupe_key)
         values ($1, $2, $3, $4, $5, $6)
         on conflict (dedupe_key) do nothing
         returning id`,
        [n.recipient, n.kind, n.taskId, n.title, n.link, n.dedupeKey],
      );
      if (res.rows.length) out[n.kind === "task_due_soon" ? "due_soon" : "overdue"] += 1;
    }
  }
  return out;
};

/** Run by /api/cron/notifications at 08:00 Dubai. */
export const TASK_NOTICE_JOBS: [string, JobFn][] = [["task_notices", taskNoticesJob]];

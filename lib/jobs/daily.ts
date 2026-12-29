/**
 * The daily job (run by Vercel Cron, or by an Admin for a chosen date).
 *
 * Safe to run twice: each job writes one job_runs row per day (a second run
 * the same day is skipped), and every reminder, email and repeating task has
 * a unique key in the database, so nothing is ever created twice.
 * Each job runs in its own transaction.
 */
import type { SqlClient } from "../db/sql";
import { emailLayout, listHtml } from "../email/render";
import { formatAed } from "../money";
import { nextRetainerDate } from "../proposals/plan";
import { addDays, daysBetween, formatDate, isoDate, type IsoDate } from "../tax-rules/dates";
import { computeLegalDeadline } from "../tax-rules/deadlines";
import { expectedEndFor } from "../tax-rules/timeline";
import { loadJobContext, notify, numberList, numberValue, queueJobEmail, recordReminder, type JobContext } from "./context";
import { clientDocThresholdsReached, duePeriods, followUpBucket, newThresholds, staffDeadlineThresholdsReached } from "./plan";

export interface JobOptions {
  /** EMAIL_LIVE === "true": emails are queued to send; otherwise held and never sent */
  emailLive: boolean;
}

export interface JobResult {
  job: string;
  status: "ran" | "skipped" | "failed";
  details: Record<string, number>;
  error?: string;
}

type JobFn = (sql: SqlClient, ctx: JobContext, runDate: IsoDate, opts: JobOptions) => Promise<Record<string, number>>;

async function runJob(sql: SqlClient, name: string, runDate: IsoDate, fn: () => Promise<Record<string, number>>): Promise<JobResult> {
  // one row per job per day; a failed run may be retried the same day
  const claim = await sql.query<{ id: string }>(
    `insert into public.job_runs (job_name, run_date) values ($1, $2)
     on conflict (job_name, run_date) do update set status = 'running', started_at = now(), finished_at = null
       where public.job_runs.status = 'failed'
     returning id`,
    [name, runDate],
  );
  const runId = claim.rows[0]?.id;
  if (!runId) return { job: name, status: "skipped", details: {} };

  await sql.query("begin");
  try {
    const details = await fn();
    await sql.query("commit");
    await sql.query(`update public.job_runs set status = 'succeeded', finished_at = now(), details = $2::jsonb where id = $1`, [runId, JSON.stringify(details)]);
    return { job: name, status: "ran", details };
  } catch (error) {
    await sql.query("rollback");
    const message = error instanceof Error ? error.message : String(error);
    await sql.query(`update public.job_runs set status = 'failed', finished_at = now(), details = $2::jsonb where id = $1`, [runId, JSON.stringify({ error: message })]);
    return { job: name, status: "failed", details: {}, error: message };
  }
}

// ------------------------------------------------------------------ repeating work
const recurrencesJob: JobFn = async (sql, ctx, runDate, opts) => {
  const due = await sql.query<{
    id: string;
    client_id: string;
    service_id: string;
    frequency: "monthly" | "quarterly" | "yearly" | "every_14_days";
    next_run: string;
    vat_period_start_month: number | null;
    owner_id: string | null;
    legal_name: string;
  }>(
    `select r.id, r.client_id, r.service_id, r.frequency, r.next_run::text, c.vat_period_start_month, c.owner_id, c.legal_name
     from public.recurrences r
     join public.clients c on c.id = r.client_id
     join public.services s on s.id = r.service_id
     where r.active and r.archived_at is null and r.next_run <= $1 and c.archived_at is null and s.enabled`,
    [runDate],
  );
  let created = 0;
  let emails = 0;
  for (const rec of due.rows) {
    const service = ctx.services.get(rec.service_id);
    if (!service) continue;
    const plan = duePeriods({ frequency: rec.frequency, nextRun: isoDate(rec.next_run), vatStartMonth: rec.vat_period_start_month }, runDate);
    for (const period of plan.periods) {
      const exists = await sql.query(`select 1 from public.tasks where recurrence_id = $1 and period_start = $2 and archived_at is null`, [rec.id, period.start]);
      if (exists.rows.length > 0) continue;
      const prev = await sql.query<{ id: string; assignee_id: string | null; reviewer_id: string | null }>(
        `select id, assignee_id, reviewer_id from public.tasks where recurrence_id = $1 and archived_at is null order by period_start desc nulls last limit 1`,
        [rec.id],
      );
      const deadline = computeLegalDeadline(
        { ruleType: service.ruleType, taxRuleKey: service.taxRuleKey, periodEnd: period.end },
        ctx.rules,
        { calendar: ctx.calendar, shiftOnNonWorkingDay: ctx.shiftOnNonWorkingDay },
      );
      const legal = deadline.kind === "date" ? deadline.date : null;
      const p = prev.rows[0];
      const taskRes = await sql.query<{ id: string }>(`select public.create_task($1::jsonb) as id`, [
        JSON.stringify({
          client_id: rec.client_id,
          service_id: rec.service_id,
          period_label: period.label,
          period_start: period.start,
          period_end: period.end,
          assignee_id: p?.assignee_id ?? rec.owner_id,
          reviewer_id: p?.reviewer_id ?? null,
          legal_deadline: legal,
          legal_deadline_source: legal ? "rule" : "none",
          legal_deadline_rule_key: deadline.kind === "date" ? deadline.ruleKey : null,
          expected_end: expectedEndFor(service.trackerCode, service.expectedDays, runDate, legal),
          started_at: runDate,
          recurrence_id: rec.id,
          copy_from_task_id: p?.id ?? null, // last period's notes and checklist
        }),
      ]);
      const taskId = taskRes.rows[0]?.id;
      if (!taskId) continue;
      created += 1;

      const isVat = service.code === "VAT-2.4";
      const email = await queueJobEmail(sql, ctx, opts.emailLive, {
        templateKey: isVat ? "vat_data_request" : "ct_data_request",
        clientId: rec.client_id,
        taskId,
        dedupeKey: `recurrence:${rec.id}:${period.end}`,
        vars: {
          period_label: period.label,
          deadline: legal ? formatDate(legal) : "to be confirmed",
          checklist_html: listHtml(ctx.serviceDocs.get(rec.service_id) ?? []),
        },
      });
      if (email) emails += 1;
      const assignee = p?.assignee_id ?? rec.owner_id;
      if (assignee) await notify(sql, assignee, "new_repeating_task", `New ${service.shortName}: ${rec.legal_name}`, period.label, `/tasks/${taskId}`);
    }
    await sql.query(`update public.recurrences set next_run = $2 where id = $1`, [rec.id, plan.nextRun]);
  }
  if (created > 0) await notify(sql, null, "new_repeating_tasks", `${created} repeating task${created === 1 ? "" : "s"} created`, `Daily job, ${formatDate(runDate)}`, "/tasks?filter=open");
  return { tasks_created: created, data_requests: emails };
};

// ------------------------------------------------------------------ reminders
interface OpenTask {
  id: string;
  client_id: string;
  assignee_id: string | null;
  owner_id: string | null;
  started_at: string;
  legal_deadline: string | null;
  days_since_update: number;
  last_update_date: string;
  stage: string;
  period_label: string | null;
  service_id: string;
  client_status: string;
  legal_name: string;
  missing: number;
}

const remindersJob: JobFn = async (sql, ctx, runDate, opts) => {
  const tasks = (
    await sql.query<OpenTask>(
      `select t.id, t.client_id, t.assignee_id, c.owner_id, t.started_at::text, t.legal_deadline::text,
              ($1::date - (t.last_update_at at time zone 'Asia/Dubai')::date) as days_since_update,
              (t.last_update_at at time zone 'Asia/Dubai')::date::text as last_update_date,
              t.stage, t.period_label, t.service_id, c.status as client_status, c.legal_name,
              (select count(*) from public.task_checklist k where k.task_id = t.id and k.required and not k.received and k.archived_at is null)::int as missing
       from public.tasks t join public.clients c on c.id = t.client_id
       where t.archived_at is null and t.status in ('open', 'waiting_on_client', 'with_fta') and t.started_at <= $1`,
      [runDate],
    )
  ).rows;
  const keys = new Set(
    (
      await sql.query<{ dedupe_key: string }>(`select dedupe_key from public.reminders where task_id = any($1::uuid[])`, [tasks.map((t) => t.id)])
    ).rows.map((r) => r.dedupe_key),
  );
  const clientDays = numberList(ctx, "client_missing_docs_reminder_days", [3, 7, 14]).sort((a, b) => a - b);
  const lastClientDay = clientDays[clientDays.length - 1] ?? 14;
  const staffDays = numberList(ctx, "staff_deadline_reminder_days", [14, 7, 1]);
  const noUpdateDays = numberValue(ctx, "no_update_alert_days", 14);
  const out = { client_reminders: 0, not_responding: 0, staff_deadline: 0, staff_no_update: 0, head_alerts: 0, follow_ups: 0 };

  for (const t of tasks) {
    const service = ctx.services.get(t.service_id);
    if (!service) continue;
    const started = isoDate(t.started_at);

    // Client: missing documents on day 3, 7 and 14, then "Not responding"
    if (t.missing > 0 && t.stage === (await firstStage(sql, t.service_id, ctx))) {
      const reached = clientDocThresholdsReached(started, runDate, clientDays);
      const recorded = new Set(clientDays.filter((d) => keys.has(`client_docs:${t.id}:${d}`)));
      const { record, send } = newThresholds(reached, recorded, "max");
      for (const d of record) await recordReminder(sql, { taskId: t.id, clientId: t.client_id, audience: "client", kind: `missing_docs_day_${d}`, runDate, dedupeKey: `client_docs:${t.id}:${d}` });
      if (send !== null) {
        const missing = await sql.query<{ label: string }>(`select label from public.task_checklist where task_id = $1 and required and not received and archived_at is null order by sort_order`, [t.id]);
        const email = await queueJobEmail(sql, ctx, opts.emailLive, {
          templateKey: "document_reminder",
          clientId: t.client_id,
          taskId: t.id,
          dedupeKey: `client_docs_email:${t.id}:${send}`,
          vars: {
            service_name: service.shortName,
            period_label: t.period_label ?? "",
            deadline: t.legal_deadline ? formatDate(isoDate(t.legal_deadline)) : "soon",
            checklist_html: listHtml(missing.rows.map((m) => m.label)),
          },
        });
        if (email) out.client_reminders += 1;
        if (send === lastClientDay && !["not_responding", "inactive"].includes(t.client_status)) {
          await sql.query(`update public.clients set status = 'not_responding' where id = $1`, [t.client_id]);
          t.client_status = "not_responding";
          out.not_responding += 1;
          // the account owner, and the Head of department (an escalation)
          for (const who of new Set([...(t.owner_id ? [t.owner_id] : []), ...ctx.heads])) {
            await notify(sql, who, "client_not_responding", `${t.legal_name} is not responding`, `No documents after ${lastClientDay} days`, `/clients/${t.client_id}`);
          }
        }
      }
    }

    // who looks after it: the assignee, or the client's account owner while nobody has it yet
    const person = t.assignee_id ?? t.owner_id;

    // Staff: 14, 7 and 1 days before the deadline
    if (t.legal_deadline && person) {
      const deadline = isoDate(t.legal_deadline);
      const reached = staffDeadlineThresholdsReached(deadline, runDate, staffDays);
      const recorded = new Set(staffDays.filter((d) => keys.has(`staff_deadline:${t.id}:${deadline}:${d}`)));
      const { record, send } = newThresholds(reached, recorded, "min");
      for (const d of record) await recordReminder(sql, { taskId: t.id, audience: "staff", kind: `deadline_in_${d}`, runDate, dedupeKey: `staff_deadline:${t.id}:${deadline}:${d}` });
      if (send !== null) {
        await notify(sql, person, "deadline_soon", `${t.legal_name}: ${service.shortName} due ${formatDate(deadline)}`, `${send} day${send === 1 ? "" : "s"} or less to go`, `/tasks/${t.id}`);
        out.staff_deadline += 1;
      }
    }

    // Staff: no update for 14 days
    if (t.days_since_update >= noUpdateDays && t.assignee_id) {
      if (await recordReminder(sql, { taskId: t.id, audience: "staff", kind: "no_update", runDate, dedupeKey: `no_update:${t.id}:${t.last_update_date}` })) {
        await notify(sql, t.assignee_id, "no_update", `No update for ${t.days_since_update} days: ${t.legal_name}`, service.shortName, `/tasks/${t.id}`);
        out.staff_no_update += 1;
      }
    }

    // Head of department: overdue, or past the expected time (the whole team's work).
    // Overdue: the person who has the task is told too, once.
    const overdue = t.legal_deadline !== null && t.legal_deadline < runDate;
    const pastExpected = service.expectedDays !== null && runDate > addDays(started, service.expectedDays);
    for (const [flag, kind, key] of [
      [overdue, "overdue", `head_overdue:${t.id}:${t.legal_deadline}`],
      [pastExpected, "past_expected", `head_past_expected:${t.id}:${t.started_at}`],
    ] as const) {
      if (!flag) continue;
      if (await recordReminder(sql, { taskId: t.id, audience: "head", kind, runDate, dedupeKey: key })) {
        for (const who of new Set([...ctx.heads, ...(kind === "overdue" && person ? [person] : [])])) {
          await notify(sql, who, kind, `${kind === "overdue" ? "Overdue" : "Past expected time"}: ${t.legal_name}`, service.shortName, `/tasks/${t.id}`);
        }
        out.head_alerts += 1;
      }
    }

    // Deregistration follow-up every 14 days while With FTA
    if (service.followUpEveryDays && service.followUpStage === t.stage && t.assignee_id) {
      const bucket = followUpBucket(started, runDate, service.followUpEveryDays);
      if (bucket >= 1 && (await recordReminder(sql, { taskId: t.id, audience: "staff", kind: "fta_follow_up", runDate, dedupeKey: `follow_up:${t.id}:${bucket}` }))) {
        await notify(sql, t.assignee_id, "fta_follow_up", `Check EmaraTax: ${t.legal_name}`, `${service.shortName} is still with the FTA`, `/tasks/${t.id}`);
        out.follow_ups += 1;
      }
    }
  }
  return out;
};

const firstStageCache = new Map<string, string>();
async function firstStage(sql: SqlClient, serviceId: string, _ctx: JobContext): Promise<string> {
  const cached = firstStageCache.get(serviceId);
  if (cached) return cached;
  const r = await sql.query<{ stage: string }>(`select t.stages[1] as stage from public.services s join public.tracker_types t on t.id = s.tracker_type_id where s.id = $1`, [serviceId]);
  const stage = r.rows[0]?.stage ?? "";
  firstStageCache.set(serviceId, stage);
  return stage;
}

// ------------------------------------------------------------------ renewals
const renewalsJob: JobFn = async (sql, ctx, runDate, opts) => {
  const before = numberValue(ctx, "renewal_reminder_days_before", 30);
  const until = addDays(runDate, before);
  const out = { licence_reminders: 0, retainer_reminders: 0 };
  const licences = await sql.query<{ id: string; legal_name: string; owner_id: string | null; trade_license_expiry: string }>(
    `select id, legal_name, owner_id, trade_license_expiry::text from public.clients
     where archived_at is null and status <> 'inactive' and trade_license_expiry between $1 and $2`,
    [runDate, until],
  );
  for (const c of licences.rows) {
    if (!(await recordReminder(sql, { clientId: c.id, audience: "client", kind: "licence_renewal", runDate, dedupeKey: `renewal:licence:${c.id}:${c.trade_license_expiry}` }))) continue;
    await queueJobEmail(sql, ctx, opts.emailLive, {
      templateKey: "renewal_reminder",
      clientId: c.id,
      dedupeKey: `renewal_email:licence:${c.id}:${c.trade_license_expiry}`,
      vars: { item: "trade licence", expiry_date: formatDate(isoDate(c.trade_license_expiry)) },
    });
    // the account owner; a client with no owner: the Head of department, so the renewal isn't missed
    for (const who of c.owner_id ? [c.owner_id] : ctx.heads) {
      await notify(sql, who, "licence_renewal", `Trade licence expiring: ${c.legal_name}`, formatDate(isoDate(c.trade_license_expiry)), `/clients/${c.id}`);
    }
    out.licence_reminders += 1;
  }
  const retainers = await sql.query<{ id: string; ref_no: string; client_id: string; created_by: string | null; valid_until: string }>(
    `select id, ref_no, client_id, created_by, valid_until::text from public.proposals
     where archived_at is null and status = 'accepted' and payment_term = 'retainer' and valid_until between $1 and $2`,
    [runDate, until],
  );
  for (const p of retainers.rows) {
    if (!(await recordReminder(sql, { clientId: p.client_id, audience: "staff", kind: "retainer_renewal", runDate, dedupeKey: `renewal:retainer:${p.id}:${p.valid_until}` }))) continue;
    if (p.created_by) await notify(sql, p.created_by, "retainer_renewal", `Retainer ${p.ref_no} ends ${formatDate(isoDate(p.valid_until))}`, "Prepare the renewal proposal", `/proposals/${p.id}`);
    out.retainer_reminders += 1;
  }
  return out;
};

// ------------------------------------------------------------------ daily summary
const SUMMARY_MAX = 20;

/**
 * The morning email, for staff who chose "daily summary email" for at least one type of
 * notification (Your account → Notifications). It lists only the types they chose it for.
 */
const dailySummaryJob: JobFn = async (sql, ctx, runDate, opts) => {
  const people = await sql.query<{ id: string; email: string; full_name: string; types: string[] }>(
    `select p.id, p.email, p.full_name, array_agg(s.type order by s.type) as types
     from public.profiles p join public.notification_settings s on s.user_id = p.id
     where s.delivery = 'daily' and p.active and p.archived_at is null
     group by p.id, p.email, p.full_name`,
  );
  let sent = 0;
  for (const p of people.rows) {
    // since the last summary (at most since yesterday morning), so nothing is listed twice
    const updates = await sql.query<{ title: string }>(
      `select title from public.notifications
       where (user_id = $1 or user_id is null) and type = any ($3::text[]) and archived_at is null
         and created_at > greatest(
           ($2::date - 1)::timestamp at time zone 'Asia/Dubai',
           (select max(created_at) from public.email_outbox where template_key = 'daily_summary' and left(dedupe_key, 50) = 'daily_summary:' || $1::text)
         )
       order by created_at desc`,
      [p.id, runDate, p.types],
    );
    const shown = updates.rows.slice(0, SUMMARY_MAX);
    const due = !p.types.includes("deadline") ? { rows: [] } : await sql.query<{ client: string; service: string; deadline: string }>(
      `select c.legal_name as client, s.short_name as service, t.legal_deadline::text as deadline
       from public.tasks t join public.clients c on c.id = t.client_id join public.services s on s.id = t.service_id
       where t.assignee_id = $1 and t.status in ('open', 'waiting_on_client', 'with_fta') and t.legal_deadline between $2::date and $2::date + 7
       order by t.legal_deadline`,
      [p.id, runDate],
    );
    if (updates.rows.length === 0 && due.rows.length === 0) continue;
    const html = [
      `<p>Good morning ${escapeText(p.full_name.split(" ")[0] ?? "")},</p>`,
      due.rows.length ? `<p><strong>Due in the next 7 days</strong></p>${listHtml(due.rows.map((d) => `${d.client}: ${d.service} (${formatDate(isoDate(d.deadline))})`))}` : "",
      shown.length ? `<p><strong>Updates</strong></p>${listHtml(shown.map((u) => u.title))}` : "",
      updates.rows.length > shown.length ? `<p>and ${updates.rows.length - shown.length} more, on the Notifications page.</p>` : "",
    ].join("");
    const res = await sql.query<{ id: string }>(
      `insert into public.email_outbox (to_addresses, subject, html, template_key, status, dedupe_key)
       values (array[$1], $2, $3, 'daily_summary', $4, $5) on conflict (dedupe_key) do nothing returning id`,
      [p.email, `Your FinApt Tax summary for ${formatDate(runDate)}`, emailLayout(html, { name: ctx.companyName }), opts.emailLive ? "queued" : "held", `daily_summary:${p.id}:${runDate}`],
    );
    if (res.rows.length) sent += 1;
  }
  return { summaries: sent };
};

function escapeText(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);
}

// ------------------------------------------------------------------ proposals
/** Sent proposals past their "valid until" date become Expired. */
const proposalsJob: JobFn = async (sql, _ctx, runDate) => {
  const res = await sql.query<{ id: string; ref_no: string; created_by: string | null }>(
    `update public.proposals set status = 'expired' where status = 'sent' and valid_until < $1 and archived_at is null returning id, ref_no, created_by`,
    [runDate],
  );
  for (const p of res.rows) {
    if (p.created_by) await notify(sql, p.created_by, "proposal_expired", `Proposal ${p.ref_no} expired`, "No answer before it ran out. Renew it if the client is still interested.", `/proposals/${p.id}`);
  }
  return { expired: res.rows.length };
};

// ------------------------------------------------------------------ invoices
/**
 * Overdue invoices, payment reminders (client at 7, 14 and 30 days past due;
 * Head of department at 30+), and retainer invoices on the same date each
 * month or quarter.
 */
const invoicesJob: JobFn = async (sql, ctx, runDate, opts) => {
  const out = { overdue: 0, client_reminders: 0, head_alerts: 0, retainer_invoices: 0 };

  const overdue = await sql.query<{ id: string }>(
    `update public.invoices set status = 'overdue'
     where status in ('raised', 'partly_paid') and due_at < $1 and archived_at is null returning id`,
    [runDate],
  );
  out.overdue = overdue.rows.length;

  const clientDays = numberList(ctx, "invoice_overdue_client_reminder_days", [7, 14, 30]).sort((a, b) => a - b);
  const headDays = numberValue(ctx, "invoice_overdue_head_alert_days", 30);
  const open = await sql.query<{ id: string; client_id: string; invoice_no: string; due_at: string; total_fils: number; paid: number; legal_name: string }>(
    `select i.id, i.client_id, i.invoice_no, i.due_at::text, i.total_fils::float8 as total_fils,
            coalesce((select sum(p.amount_fils) from public.payments p where p.invoice_id = i.id and p.archived_at is null), 0)::float8 as paid,
            c.legal_name
     from public.invoices i join public.clients c on c.id = i.client_id
     where i.status = 'overdue' and i.archived_at is null`,
  );
  for (const inv of open.rows) {
    const late = daysBetween(isoDate(inv.due_at), runDate);
    const recorded = new Set(
      (await sql.query<{ dedupe_key: string }>(`select dedupe_key from public.reminders where invoice_id = $1`, [inv.id])).rows.map((r) => r.dedupe_key),
    );
    const reached = clientDays.filter((d) => late >= d);
    const { record, send } = newThresholds(reached, new Set(clientDays.filter((d) => recorded.has(`invoice_client:${inv.id}:${d}`))), "max");
    for (const d of record) await recordReminder(sql, { invoiceId: inv.id, clientId: inv.client_id, audience: "client", kind: `invoice_overdue_${d}`, runDate, dedupeKey: `invoice_client:${inv.id}:${d}` });
    if (send !== null) {
      const sent = await queueJobEmail(sql, ctx, opts.emailLive, {
        templateKey: "invoice_reminder",
        clientId: inv.client_id,
        invoiceId: inv.id,
        dedupeKey: `invoice_reminder_email:${inv.id}:${send}`,
        vars: { invoice_no: inv.invoice_no, amount: formatAed(inv.total_fils - inv.paid), due_date: formatDate(isoDate(inv.due_at)) },
      });
      if (sent) out.client_reminders += 1;
    }
    if (late >= headDays && (await recordReminder(sql, { invoiceId: inv.id, audience: "head", kind: "invoice_overdue_head", runDate, dedupeKey: `invoice_head:${inv.id}` }))) {
      for (const head of ctx.heads) {
        await notify(sql, head, "invoice_overdue", `Invoice ${inv.invoice_no} is ${late} days overdue`, `${inv.legal_name} · ${formatAed(inv.total_fils - inv.paid)} outstanding`, `/payments/${inv.id}`);
      }
      out.head_alerts += 1;
    }
  }

  // retainers: one invoice on the same date each month / quarter
  const retainers = await sql.query<{ id: string; ref_no: string; client_id: string; retainer_frequency: "monthly" | "quarterly"; next_retainer_date: string; valid_until: string | null; vat_rate_bp: number }>(
    `select id, ref_no, client_id, retainer_frequency, next_retainer_date::text, valid_until::text, vat_rate_bp
     from public.proposals
     where status = 'accepted' and payment_term = 'retainer' and next_retainer_date <= $1 and archived_at is null`,
    [runDate],
  );
  for (const p of retainers.rows) {
    const fee = (await sql.query<{ fee: number }>(`select coalesce(sum(unit_fee_fils), 0)::float8 as fee from public.proposal_lines where proposal_id = $1 and archived_at is null`, [p.id])).rows[0]?.fee ?? 0;
    let next = isoDate(p.next_retainer_date);
    let guard = 0;
    while (next <= runDate && (p.valid_until === null || next <= p.valid_until) && guard++ < 24) {
      const exists = await sql.query(`select 1 from public.invoices where proposal_id = $1 and trigger_event = 'retainer' and raise_from = $2`, [p.id, next]);
      if (exists.rows.length === 0 && fee > 0) {
        await sql.query(
          `insert into public.invoices (proposal_id, client_id, description, trigger_event, raise_from, date_of_supply, vat_rate_bp, amount_fils, vat_fils, total_fils, status)
           values ($1, $2, $3, 'retainer', $4, $4, $5, $6, public.vat_half_up($6, $5), $6 + public.vat_half_up($6, $5), 'to_raise')`,
          [p.id, p.client_id, `${p.ref_no}: retainer ${formatDate(next)}`, next, p.vat_rate_bp, fee],
        );
        out.retainer_invoices += 1;
      }
      next = nextRetainerDate(next, p.retainer_frequency);
    }
    await sql.query(`update public.proposals set next_retainer_date = $2 where id = $1`, [p.id, next]);
  }
  return out;
};

export const DAILY_JOBS: [string, JobFn][] = [
  ["proposals", proposalsJob],
  ["invoices", invoicesJob],
  ["recurrences", recurrencesJob],
  ["reminders", remindersJob],
  ["renewals", renewalsJob],
  ["daily_summary", dailySummaryJob],
];

/** Runs every daily job for `runDate` (today in Dubai, or a chosen date when an Admin runs it). */
export async function runDailyJobs(sql: SqlClient, runDate: IsoDate, opts: JobOptions, jobs: [string, JobFn][] = DAILY_JOBS): Promise<JobResult[]> {
  const ctx = await loadJobContext(sql);
  const results: JobResult[] = [];
  for (const [name, fn] of jobs) results.push(await runJob(sql, name, runDate, () => fn(sql, ctx, runDate, opts)));
  return results;
}

export type { JobFn };

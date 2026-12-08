/** Everything the daily job needs to know, read once per run. */
import type { SqlClient } from "../db/sql";
import { renderEmail, type TemplateVars } from "../email/render";
import { UAE_WEEKEND, isoDate, type IsoWeekday, type WorkingCalendar } from "../tax-rules/dates";
import type { DeadlineRuleType } from "../tax-rules/deadlines";
import type { RuleUnit, TaxRule } from "../tax-rules/rules";

export interface JobService {
  id: string;
  code: string;
  shortName: string;
  trackerCode: string;
  expectedDays: number | null;
  followUpEveryDays: number | null;
  followUpStage: string | null;
  ruleType: DeadlineRuleType;
  taxRuleKey: string | null;
}

export interface JobContext {
  rules: TaxRule[];
  calendar: WorkingCalendar;
  shiftOnNonWorkingDay: boolean;
  settings: Record<string, unknown>;
  templates: Map<string, { subject: string; body_html: string }>;
  companyName: string;
  services: Map<string, JobService>;
  serviceDocs: Map<string, string[]>;
  heads: string[];
}

const DAY: Record<string, IsoWeekday> = { MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6, SUN: 7 };

export async function loadJobContext(sql: SqlClient): Promise<JobContext> {
  const [rules, holidays, settings, templates, services, docs, heads] = await Promise.all([
    sql.query<{ key: string; name: string; value: string; unit: string; legal_reference: string; source_url: string | null; effective_from: string; effective_to: string | null; confirmed_by_tax_team: boolean }>(
      `select key, name, value, unit, legal_reference, source_url, effective_from::text, effective_to::text, confirmed_by_tax_team from public.tax_rules where archived_at is null`,
    ),
    sql.query<{ date: string }>(`select date::text from public.public_holidays where archived_at is null`),
    sql.query<{ key: string; value: unknown }>(`select key, value from public.settings`),
    sql.query<{ key: string; subject: string; body_html: string }>(`select key, subject, body_html from public.email_templates where archived_at is null`),
    sql.query<{ id: string; code: string; short_name: string; tracker: string; expected_days: number | null; follow_up_every_days: number | null; follow_up_stage: string | null; rule_type: string | null; tax_rule_key: string | null }>(
      `select s.id, s.code, s.short_name, t.code as tracker, t.expected_days, t.follow_up_every_days, t.follow_up_stage, d.rule_type, d.tax_rule_key
       from public.services s join public.tracker_types t on t.id = s.tracker_type_id
       left join public.deadline_rules d on d.service_id = s.id and d.archived_at is null`,
    ),
    sql.query<{ service_id: string; label: string }>(`select service_id, label from public.service_checklist_items where archived_at is null and kind = 'document' order by sort_order`),
    sql.query<{ id: string }>(`select id from public.profiles where role = 'head' and active and archived_at is null`),
  ]);
  const settingsMap = Object.fromEntries(settings.rows.map((s) => [s.key, s.value]));
  const weekend = Array.isArray(settingsMap.weekend_days)
    ? (settingsMap.weekend_days as unknown[]).map((d) => DAY[String(d)]).filter((d): d is IsoWeekday => d !== undefined)
    : [...UAE_WEEKEND];
  const serviceDocs = new Map<string, string[]>();
  for (const d of docs.rows) serviceDocs.set(d.service_id, [...(serviceDocs.get(d.service_id) ?? []), d.label]);

  return {
    rules: rules.rows.map((r) => ({
      key: r.key,
      name: r.name,
      value: r.value,
      unit: r.unit as RuleUnit,
      legalReference: r.legal_reference,
      sourceUrl: r.source_url,
      effectiveFrom: isoDate(r.effective_from),
      effectiveTo: r.effective_to ? isoDate(r.effective_to) : null,
      confirmedByTaxTeam: r.confirmed_by_tax_team,
    })),
    calendar: { holidays: new Set(holidays.rows.map((h) => h.date)), weekend: weekend.length ? weekend : [...UAE_WEEKEND] },
    shiftOnNonWorkingDay: settingsMap.shift_deadline_on_holiday === true,
    settings: settingsMap,
    templates: new Map(templates.rows.map((t) => [t.key, { subject: t.subject, body_html: t.body_html }])),
    companyName: typeof settingsMap.company_name === "string" ? settingsMap.company_name : "FinApt Group",
    services: new Map(
      services.rows.map((s) => [
        s.id,
        {
          id: s.id,
          code: s.code,
          shortName: s.short_name,
          trackerCode: s.tracker,
          expectedDays: s.expected_days,
          followUpEveryDays: s.follow_up_every_days,
          followUpStage: s.follow_up_stage,
          ruleType: (s.rule_type ?? "manual") as DeadlineRuleType,
          taxRuleKey: s.tax_rule_key,
        },
      ]),
    ),
    serviceDocs,
    heads: heads.rows.map((h) => h.id),
  };
}

export function numberList(ctx: JobContext, key: string, fallback: number[]): number[] {
  const v = ctx.settings[key];
  return Array.isArray(v) && v.every((n) => typeof n === "number") ? (v as number[]) : fallback;
}

export function numberValue(ctx: JobContext, key: string, fallback: number): number {
  const v = ctx.settings[key];
  return typeof v === "number" ? v : fallback;
}

/**
 * Puts a client email in the outbox (held while EMAIL_LIVE is off). The
 * dedupe key makes a second call with the same key do nothing.
 * Returns the outbox id, or null if not sent (no contact, or already sent).
 */
export async function queueJobEmail(
  sql: SqlClient,
  ctx: JobContext,
  live: boolean,
  e: { templateKey: string; clientId: string; vars: TemplateVars; dedupeKey: string; taskId?: string | null; invoiceId?: string | null; proposalId?: string | null },
): Promise<string | null> {
  const tpl = ctx.templates.get(e.templateKey);
  if (!tpl) return null;
  const who = await sql.query<{ legal_name: string; name: string | null; email: string | null }>(
    `select c.legal_name, k.name, k.email from public.clients c
     left join lateral (
       select name, email from public.client_contacts
       where client_id = c.id and archived_at is null and email is not null
       order by is_primary desc limit 1
     ) k on true
     where c.id = $1`,
    [e.clientId],
  );
  const row = who.rows[0];
  if (!row?.email) return null;
  const rendered = renderEmail(tpl, { client_name: row.legal_name, contact_name: row.name ?? row.legal_name, company_name: ctx.companyName, ...e.vars }, { name: ctx.companyName });
  const res = await sql.query<{ id: string }>(
    `insert into public.email_outbox (to_addresses, subject, html, template_key, client_id, task_id, invoice_id, proposal_id, status, dedupe_key)
     values (array[$1], $2, $3, $4, $5, $6, $7, $8, $9, $10)
     on conflict (dedupe_key) do nothing
     returning id`,
    [row.email, rendered.subject, rendered.html, e.templateKey, e.clientId, e.taskId ?? null, e.invoiceId ?? null, e.proposalId ?? null, live ? "queued" : "held", e.dedupeKey],
  );
  return res.rows[0]?.id ?? null;
}

export async function notify(sql: SqlClient, userId: string | null, kind: string, title: string, body: string | null, link: string | null): Promise<void> {
  await sql.query(`insert into public.notifications (user_id, kind, title, body, link) values ($1, $2, $3, $4, $5)`, [userId, kind, title, body, link]);
}

/** Records a reminder once. Returns true only the first time this key is seen. */
export async function recordReminder(
  sql: SqlClient,
  r: { taskId?: string | null; clientId?: string | null; invoiceId?: string | null; audience: "client" | "staff" | "head"; kind: string; runDate: string; dedupeKey: string },
): Promise<string | null> {
  const res = await sql.query<{ id: string }>(
    `insert into public.reminders (task_id, client_id, invoice_id, audience, kind, scheduled_for, sent_at, dedupe_key)
     values ($1, $2, $3, $4, $5, $6, now(), $7)
     on conflict (dedupe_key) do nothing
     returning id`,
    [r.taskId ?? null, r.clientId ?? null, r.invoiceId ?? null, r.audience, r.kind, r.runDate, r.dedupeKey],
  );
  return res.rows[0]?.id ?? null;
}

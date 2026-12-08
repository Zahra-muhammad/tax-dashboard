/**
 * Preview mode: the same rows the real pages load from Supabase, read with
 * plain SQL from the in-memory demo database (lib/preview/db.ts).
 *
 * Every function here runs inside `asViewer`, which switches to the
 * "authenticated" role with the viewer's id, exactly like Supabase's API does.
 * So Row Level Security decides what each role sees, just as in the real app.
 *
 * No "server-only" import here, so the db tests can run these too.
 */
import { z } from "zod";
import type { FeedItem } from "@/components/dashboard/DashboardView";
import { clientListRowSchema, type ClientListFilters, type ClientListRow } from "@/lib/clients/list";
import { CLIENT_STATUSES, TAX_TREATMENTS } from "@/lib/clients/schema";
import { buildDashboard, lastReminderDay, type Dashboard, type DashboardInput } from "@/lib/dashboard/model";
import type { SqlClient } from "@/lib/db/sql";
import { OPEN_STATUSES, type FilterContext, type TaskRow } from "@/lib/tasks/model";
import { isoDate, type IsoDate } from "@/lib/tax-rules/dates";
import type { RuleUnit, TaxRule } from "@/lib/tax-rules/rules";

/** Same as numberSetting() in lib/data/rules.ts (that file is server-only). */
function numberSetting(settings: Record<string, unknown>, key: string, fallback: number): number {
  const v = settings[key];
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

/** A transaction that can run several queries in a row (PGlite's transaction fits). */
export interface PreviewTx extends SqlClient {
  exec(sql: string): Promise<unknown>;
}

export interface PreviewDatabase {
  transaction<T>(fn: (tx: PreviewTx) => Promise<T>): Promise<T>;
}

/**
 * Runs `fn` as the given staff member: same role and user id as a real
 * Supabase request, so RLS applies. Inside one transaction, so two pages
 * loading at once can never mix up who is asking.
 */
export function asViewer<T>(db: PreviewDatabase, userId: string, fn: (tx: PreviewTx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [userId]);
    await tx.exec("set local role authenticated");
    return fn(tx);
  });
}

/** Timestamps in the same ISO form Supabase's API returns (e.g. 2026-11-21T10:00:00Z). */
const iso = (col: string) => `to_char(${col} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;

export interface Option {
  value: string;
  label: string;
}

/** Same rows as loadTaskRows() in lib/data/tasks.ts. */
export async function previewTaskRows(tx: SqlClient, scope: { assigneeId?: string } = {}): Promise<TaskRow[]> {
  const { rows } = await tx.query<TaskRow>(
    `select t.id, t.client_id, c.legal_name as client_name, c.status as client_status, t.service_id,
            s.code as service_code, s.short_name as service_name, s.tax,
            tt.code as tracker_code, tt.stages, tt.expected_days, tt.warn_day, tt.escalate_day,
            t.stage, t.status, t.assignee_id, a.full_name as assignee_name, t.reviewer_id,
            t.period_label, t.period_end::text, t.legal_deadline::text, t.legal_deadline_source, t.legal_deadline_rule_key, t.expected_end::text,
            t.started_at::text, ${iso("t.last_update_at")} as last_update_at, t.fta_query_reply_by::text,
            ${iso("t.filed_at")} as filed_at, ${iso("t.closed_at")} as closed_at,
            coalesce((select sum(i.amount_fils) from public.invoices i
                      where i.task_id = t.id and i.status = 'to_raise' and i.archived_at is null), 0)::float8 as unbilled_fils
     from public.tasks t
     join public.clients c on c.id = t.client_id
     join public.services s on s.id = t.service_id
     join public.tracker_types tt on tt.id = s.tracker_type_id
     left join public.profiles a on a.id = t.assignee_id
     where t.archived_at is null and t.status <> 'skipped' and ($1::uuid is null or t.assignee_id = $1::uuid)
     limit 5000`,
    [scope.assigneeId ?? null],
  );
  return rows;
}

async function settingsMap(tx: SqlClient, keys: string[]): Promise<Record<string, unknown>> {
  const { rows } = await tx.query<{ key: string; value: unknown }>(`select key, value from public.settings where key = any($1::text[])`, [keys]);
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

/** Same as filterContext() in lib/data/tasks.ts. */
export async function previewFilterContext(tx: SqlClient, today: IsoDate): Promise<FilterContext> {
  const s = await settingsMap(tx, ["due_soon_days", "no_update_alert_days"]);
  return { today, dueSoonDays: numberSetting(s, "due_soon_days", 14), noUpdateDays: numberSetting(s, "no_update_alert_days", 14), month: today.slice(0, 7) };
}

/** Same as loadTaxRules() in lib/data/rules.ts: every version, read from the real seeded rows. */
export async function previewTaxRules(tx: SqlClient): Promise<TaxRule[]> {
  const { rows } = await tx.query<{ key: string; name: string; value: string; unit: string; legal_reference: string; source_url: string | null; effective_from: string; effective_to: string | null; confirmed_by_tax_team: boolean }>(
    `select key, name, value, unit, legal_reference, source_url, effective_from::text, effective_to::text, confirmed_by_tax_team
     from public.tax_rules where archived_at is null`,
  );
  return rows.map((r) => ({
    key: r.key,
    name: r.name,
    value: r.value,
    unit: r.unit as RuleUnit,
    legalReference: r.legal_reference,
    sourceUrl: r.source_url,
    effectiveFrom: isoDate(r.effective_from),
    effectiveTo: r.effective_to ? isoDate(r.effective_to) : null,
    confirmedByTaxTeam: r.confirmed_by_tax_team === true,
  }));
}

/** Rule keys not yet confirmed (for the yellow "Not yet confirmed" tag). */
export async function previewUnconfirmedRuleKeys(tx: SqlClient): Promise<Set<string>> {
  const { rows } = await tx.query<{ key: string }>(`select key from public.tax_rules where confirmed_by_tax_team = false and archived_at is null`);
  return new Set(rows.map((r) => r.key));
}

/** Same as serviceOptions() in lib/data/lookups.ts. */
export async function previewServiceOptions(tx: SqlClient): Promise<(Option & { tax: string; code: string })[]> {
  const { rows } = await tx.query<{ id: string; code: string; short_name: string; tax: string }>(
    `select id, code, short_name, tax from public.services where enabled and archived_at is null order by sort_order`,
  );
  return rows.map((s) => ({ value: s.id, label: `${s.code} ${s.short_name}`, tax: s.tax, code: s.code }));
}

/** Same as staffOptions() in lib/data/lookups.ts. */
export async function previewStaffOptions(tx: SqlClient): Promise<(Option & { role: string })[]> {
  const { rows } = await tx.query<{ id: string; full_name: string; role: string }>(
    `select id, full_name, role from public.profiles where active and archived_at is null order by full_name`,
  );
  return rows.map((p) => ({ value: p.id, label: p.full_name, role: p.role }));
}

export async function previewOpenTaskCount(tx: SqlClient, userId: string): Promise<number> {
  const { rows } = await tx.query<{ n: number }>(
    `select count(*)::int as n from public.tasks where assignee_id = $1::uuid and status = any($2::text[]) and archived_at is null`,
    [userId, OPEN_STATUSES],
  );
  return rows[0]?.n ?? 0;
}

/** The sidebar counts (clients, open proposals, open tasks per tax), as the viewer. */
export async function previewSidebarCounts(tx: SqlClient): Promise<unknown> {
  const { rows } = await tx.query<{ c: unknown }>(`select public.sidebar_counts() as c`);
  return rows[0]?.c;
}

/** Same data as loadDashboard() in lib/data/dashboard.ts, plus the updates feed. */
export async function previewDashboard(
  tx: SqlClient,
  today: IsoDate,
  user: { id: string; role: string },
  mine: boolean,
): Promise<{ dashboard: Dashboard; ctx: FilterContext; tasks: TaskRow[]; feed: FeedItem[] }> {
  const ownerFilter = mine ? user.id : null;
  const tasks = await previewTaskRows(tx, mine ? { assigneeId: user.id } : {});
  const ctx = await previewFilterContext(tx, today);
  const rules = await previewTaxRules(tx);
  const s = await settingsMap(tx, ["client_silent_alert_days", "document_expiry_warning_days", "threshold_warning_percent", "proposal_no_reply_days", "invoice_to_raise_alert_days", "holidays_reminder_month_day", "client_missing_docs_reminder_days"]);

  const clients = await tx.query<Omit<DashboardInput["clients"][number], "has_open_work">>(
    `select c.id, c.legal_name, c.status, c.tax_treatment, c.vat_trn, c.trade_license_expiry::text, c.emirates_id_expiry::text, c.passport_expiry::text,
            c.last_12m_revenue_fils::float8 as last_12m_revenue_fils, c.last_12m_taxable_sales_fils::float8 as last_12m_taxable_sales_fils,
            (select ${iso("max(m.at)")} from public.communications m where m.client_id = c.id and m.archived_at is null) as last_contact_at
     from public.clients c
     where c.archived_at is null and ($1::uuid is null or c.owner_id = $1::uuid)`,
    [ownerFilter],
  );
  const proposals = await tx.query<DashboardInput["proposals"][number]>(
    `select p.id, p.ref_no, c.legal_name as client_name, p.status, ${iso("p.sent_at")} as sent_at
     from public.proposals p join public.clients c on c.id = p.client_id
     where p.archived_at is null and ($1::uuid is null or p.created_by = $1::uuid)`,
    [ownerFilter],
  );
  const invoices = await tx.query<DashboardInput["invoices"][number]>(
    `select i.id, c.legal_name as client_name, i.status, i.total_fils::float8 as total_fils, i.amount_fils::float8 as amount_fils,
            coalesce((select sum(p.amount_fils) from public.payments p where p.invoice_id = i.id and p.archived_at is null), 0)::float8 as paid_fils,
            i.issued_at::text, i.raise_from::text, i.due_at::text,
            coalesce((select json_agg(json_build_object('amount_fils', p.amount_fils::float8, 'paid_at', p.paid_at::text)) from public.payments p where p.invoice_id = i.id and p.archived_at is null), '[]'::json) as payments
     from public.invoices i join public.clients c on c.id = i.client_id
     where i.archived_at is null and ($1::uuid is null or c.owner_id = $1::uuid)`,
    [ownerFilter],
  );
  const engagements = await tx.query<DashboardInput["engagements"][number]>(
    `select e.id, e.client_id, c.legal_name as client_name, e.provider_name, e.revenue_group, e.asp_appointed_on::text
     from public.einvoicing_engagements e join public.clients c on c.id = e.client_id
     where e.archived_at is null and ($1::uuid is null or c.owner_id = $1::uuid)`,
    [ownerFilter],
  );
  const nextYearHolidays = await tx.query(`select 1 from public.public_holidays where archived_at is null and date >= $1::date limit 1`, [
    `${Number(today.slice(0, 4)) + 1}-01-01`,
  ]);

  const openClients = new Set(tasks.filter((t) => OPEN_STATUSES.includes(t.status)).map((t) => t.client_id));
  const input: DashboardInput = {
    ctx,
    tasks,
    clients: clients.rows.map((c) => ({ ...c, has_open_work: openClients.has(c.id) })),
    proposals: proposals.rows,
    invoices: invoices.rows,
    engagements: engagements.rows,
    rules,
    settings: {
      clientSilentDays: numberSetting(s, "client_silent_alert_days", 14),
      expiryWarningDays: numberSetting(s, "document_expiry_warning_days", 30),
      thresholdWarningPercent: numberSetting(s, "threshold_warning_percent", 90),
      proposalNoReplyDays: numberSetting(s, "proposal_no_reply_days", 14),
      invoiceToRaiseAlertDays: numberSetting(s, "invoice_to_raise_alert_days", 10),
      holidaysReminderMonthDay: typeof s.holidays_reminder_month_day === "string" ? s.holidays_reminder_month_day : "12-01",
      notRespondingAfterDays: lastReminderDay(s.client_missing_docs_reminder_days),
    },
    nextYearHolidaysEntered: nextYearHolidays.rows.length > 0,
    isAdmin: user.role === "admin",
    scopeQuery: mine ? "&mine=1" : "",
  };

  // the updates feed: RLS shows my own notifications plus the ones for everyone
  const notes = await tx.query<{ id: string; user_id: string | null; kind: string; title: string; body: string | null; link: string | null; read_at: string | null; created_at: string }>(
    `select id, user_id, kind, title, body, link, ${iso("read_at")} as read_at, ${iso("created_at")} as created_at
     from public.notifications where archived_at is null order by created_at desc limit 15`,
  );
  const reads = await tx.query<{ notification_id: string }>(`select notification_id from public.notification_reads where user_id = $1::uuid`, [user.id]);
  const readSet = new Set(reads.rows.map((r) => r.notification_id));
  const feed = notes.rows.map((n) => ({
    id: n.id,
    kind: n.kind,
    title: n.title,
    body: n.body,
    link: n.link,
    created_at: n.created_at,
    unread: n.user_id ? !n.read_at : !readSet.has(n.id),
  }));

  return { dashboard: buildDashboard(input), ctx, tasks, feed };
}

/** Same rows and filters as the real Clients page. */
export async function previewClientRows(tx: SqlClient, f: ClientListFilters): Promise<ClientListRow[]> {
  const like = f.q ? `%${f.q.replace(/[%_,()]/g, " ")}%` : null;
  const status = (CLIENT_STATUSES as readonly string[]).includes(f.status) ? f.status : null;
  const treatment = (TAX_TREATMENTS as readonly string[]).includes(f.treatment) ? f.treatment : null;
  const owner = z.uuid().safeParse(f.owner).success ? f.owner : null;
  const { rows } = await tx.query<Omit<ClientListRow, "owner"> & { owner_name: string | null }>(
    `select c.id, c.legal_name, c.status, c.tax_treatment, c.ct_trn, c.vat_trn, c.trade_license_no, c.trade_license_expiry::text,
            c.emirates_id_masked, c.emirates_id_expiry::text, c.passport_expiry::text, o.full_name as owner_name
     from public.clients c left join public.profiles o on o.id = c.owner_id
     where c.archived_at is null
       and ($1::text is null or c.legal_name ilike $1 or c.trade_name ilike $1 or c.ct_trn ilike $1 or c.vat_trn ilike $1 or c.trade_license_no ilike $1)
       and ($2::text is null or c.status = $2)
       and ($3::text is null or c.tax_treatment = $3)
       and ($4::uuid is null or c.owner_id = $4::uuid)
       and ($5::text = '' or c.id in (
             select t.client_id from public.tasks t join public.services s on s.id = t.service_id where s.tax = $5 and t.archived_at is null
             union
             select r.client_id from public.recurrences r join public.services s on s.id = r.service_id where s.tax = $5 and r.active))
     order by c.legal_name
     limit 500`,
    [like, status, treatment, owner, f.service],
  );
  // same checks as the real page's rows
  return z.array(clientListRowSchema).parse(rows.map(({ owner_name, ...r }) => ({ ...r, owner: owner_name ? { full_name: owner_name } : null })));
}

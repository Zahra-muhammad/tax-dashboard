/**
 * Loads and removes the demo data in ONE transaction each, so a failure
 * leaves the database exactly as it was.
 */
import { isoDate, type IsoDate } from "../../lib/tax-rules/dates";
import type { DeadlineRuleType } from "../../lib/tax-rules/deadlines";
import type { RuleUnit, TaxRule } from "../../lib/tax-rules/rules";
import { periodEndFor, recompute } from "../../lib/calculator/recompute";
import { demoWorkspace } from "./calculations";
import { buildDemoData, DEMO_SETTINGS, type ChecklistInfo, type DemoContext, type DemoData, type DemoUsers, type ServiceInfo } from "./data";
import { insertRows, type Row, type SqlClient } from "./sql";
import { TEST_PREFIX } from "../lib/test-data";

const toIso = (value: unknown): IsoDate => {
  if (value instanceof Date) return isoDate(value.toISOString().slice(0, 10));
  return isoDate(String(value).slice(0, 10));
};

/** Reads the reference data the generator needs (services, checklists, rules, holidays). */
export async function readContext(sql: SqlClient, users: DemoUsers, today: IsoDate): Promise<DemoContext> {
  const services = await sql.query<{ id: string; code: string; stages: string[]; rule_type: string | null; tax_rule_key: string | null }>(
    `select s.id, s.code, t.stages, d.rule_type, d.tax_rule_key
     from public.services s
     join public.tracker_types t on t.id = s.tracker_type_id
     left join public.deadline_rules d on d.service_id = s.id and d.archived_at is null`,
  );
  const checklist = await sql.query<ChecklistInfo & { service_id: string }>(
    `select id, service_id, kind, label, required, sort_order from public.service_checklist_items
     where archived_at is null order by service_id, sort_order`,
  );
  const rules = await sql.query<{
    key: string;
    name: string;
    value: string;
    unit: RuleUnit;
    legal_reference: string;
    source_url: string | null;
    effective_from: unknown;
    effective_to: unknown;
    confirmed_by_tax_team: boolean;
  }>(`select key, name, value, unit, legal_reference, source_url, effective_from, effective_to, confirmed_by_tax_team
      from public.tax_rules where archived_at is null`);
  const holidays = await sql.query<{ date: unknown }>(`select date from public.public_holidays where archived_at is null`);

  const serviceMap = new Map<string, ServiceInfo>();
  for (const s of services.rows) {
    serviceMap.set(s.code, {
      id: s.id,
      code: s.code,
      stages: s.stages,
      ruleType: (s.rule_type ?? "manual") as DeadlineRuleType,
      taxRuleKey: s.tax_rule_key,
    });
  }
  const checklistMap = new Map<string, ChecklistInfo[]>();
  for (const item of checklist.rows) {
    const list = checklistMap.get(item.service_id) ?? [];
    list.push({ id: item.id, kind: item.kind, label: item.label, required: item.required, sort_order: item.sort_order });
    checklistMap.set(item.service_id, list);
  }
  const taxRules: TaxRule[] = rules.rows.map((r) => ({
    key: r.key,
    name: r.name,
    value: r.value,
    unit: r.unit,
    legalReference: r.legal_reference,
    sourceUrl: r.source_url,
    effectiveFrom: toIso(r.effective_from),
    effectiveTo: r.effective_to == null ? null : toIso(r.effective_to),
    confirmedByTaxTeam: r.confirmed_by_tax_team,
  }));

  return {
    today,
    users,
    services: serviceMap,
    checklist: checklistMap,
    rules: taxRules,
    holidays: new Set(holidays.rows.map((h) => toIso(h.date))),
  };
}

async function registerDemoRows(sql: SqlClient, table: string, rows: readonly Row[]): Promise<void> {
  await insertRows(
    sql,
    "demo_rows",
    rows.map((r) => ({ table_name: table, row_id: r.id })),
  );
}

export async function isDemoLoaded(sql: SqlClient): Promise<boolean> {
  const res = await sql.query<{ value: unknown }>(`select value from public.settings where key = 'demo_loaded'`);
  return res.rows[0]?.value === true;
}

export interface LoadSummary {
  clients: number;
  tasks: number;
  proposals: number;
  invoices: number;
  payments: number;
}

/** Inserts the demo data. `userIds` are the five demo logins (already created). */
export async function loadDemoData(sql: SqlClient, users: DemoUsers, today: IsoDate): Promise<{ data: DemoData; summary: LoadSummary }> {
  await sql.query("begin");
  try {
    if (await isDemoLoaded(sql)) {
      throw new Error("Demo data is already loaded. Run `npm run seed:reset` first.");
    }
    const ctx = await readContext(sql, users, today);
    const data = buildDemoData(ctx);

    await registerDemoRows(sql, "auth.users", [users.admin, users.head, ...users.staff].map((id) => ({ id })));

    // FinApt's address and TRN must be set before a tax invoice can be issued: the made-up
    // demo ones, only where none is set (real details an Admin entered are never replaced)
    for (const [key, value] of Object.entries(data.settings)) {
      if (!key.startsWith("company_")) continue;
      await sql.query(`update public.settings set value = $2::jsonb where key = $1 and value = 'null'::jsonb`, [key, JSON.stringify(value)]);
    }

    // parents before group members
    const parents = data.clients.filter((c) => c.parent_client_id === null);
    const members = data.clients.filter((c) => c.parent_client_id !== null);
    for (const [table, rows] of [
      ["clients", parents],
      ["clients", members],
      ["client_identity", data.client_identity],
      ["client_contacts", data.client_contacts],
      ["client_documents", data.client_documents],
      ["communications", data.communications],
      ["recurrences", data.recurrences],
      ["tasks", data.tasks],
      ["task_checklist", data.task_checklist],
      ["task_comments", data.task_comments],
      ["proposals", data.proposals],
      ["proposal_lines", data.proposal_lines],
      ["invoices", data.invoices],
      ["payments", data.payments],
      ["einvoicing_engagements", data.einvoicing_engagements],
      ["notifications", data.notifications],
    ] as const) {
      await insertRows(sql, table, rows);
      await registerDemoRows(sql, table, rows);
    }

    // proposals get their final status after their lines are in
    for (const p of data.proposal_finals) {
      // like a person would: a proposal is sent before it is accepted, rejected or expires
      if (["accepted", "rejected", "expired"].includes(p.status)) {
        await sql.query(`update public.proposals set status = 'sent', sent_at = $2, approved_by = $3, approved_at = $4 where id = $1`, [p.id, p.sent_at, p.approved_by, p.approved_at]);
      }
      await sql.query(
        `update public.proposals set status = $2, sent_at = $3, accepted_at = $4, rejected_at = $5, approved_by = $6, approved_at = $7 where id = $1`,
        [p.id, p.status, p.sent_at, p.accepted_at, p.rejected_at, p.approved_by, p.approved_at],
      );
    }

    for (const e of data.email_outbox) {
      await sql.query(
        `insert into public.email_outbox (id, to_addresses, subject, html, template_key, client_id, status)
         values ($1, string_to_array($2, ','), $3, $4, 'demo', $5, 'held')`,
        [e.id, e.to.join(","), e.subject, e.html, e.client_id],
      );
      await registerDemoRows(sql, "email_outbox", [{ id: e.id }]);
    }

    await loadDemoCalculations(sql, ctx.rules, today);

    for (const [key, value] of Object.entries(data.settings)) {
      if (key.startsWith("company_")) continue; // set before the invoices, above
      await sql.query(`update public.settings set value = $2::jsonb where key = $1`, [key, JSON.stringify(value)]);
    }
    await sql.query(`update public.settings set value = 'true'::jsonb where key = 'demo_loaded'`);

    await sql.query("commit");
    return {
      data,
      summary: {
        clients: data.clients.length,
        tasks: data.tasks.length,
        proposals: data.proposals.length,
        invoices: data.invoices.length,
        payments: data.payments.length,
      },
    };
  } catch (error) {
    await sql.query("rollback");
    throw error;
  }
}

/**
 * One draft CT calculation and one draft VAT calculation on demo tasks, so the
 * calculator pages have something to show. Made by the real calculator engine
 * from made-up files (scripts/seed/calculations.ts), with the tax rules in the
 * database. Removed with the demo data (they hang off demo tasks).
 */
async function loadDemoCalculations(sql: SqlClient, rules: readonly TaxRule[], today: IsoDate): Promise<void> {
  const pick = async (code: string) =>
    (
      await sql.query<{
        id: string;
        assignee_id: string;
        period_start: unknown;
        period_end: unknown;
        legal_name: string;
        ct_trn: string | null;
        vat_trn: string | null;
        client_type: string | null;
        legal_form: string | null;
        tax_treatment: string | null;
      }>(
        `select t.id, t.assignee_id, t.period_start, t.period_end,
                c.legal_name, c.ct_trn, c.vat_trn, c.client_type, c.legal_form, c.tax_treatment
         from public.tasks t
         join public.services s on s.id = t.service_id
         join public.clients c on c.id = t.client_id
         where s.code = $1 and t.period_start is not null and t.period_end is not null and t.filed_at is null
           and t.assignee_id is not null and t.status not in ('done', 'closed', 'skipped')
           and t.id in (select row_id from public.demo_rows where table_name = 'tasks')
         order by t.period_end, t.id limit 1`,
        [code],
      )
    ).rows[0];

  for (const [code, type] of [["CT-1.4", "ct"], ["VAT-2.4", "vat"]] as const) {
    const task = await pick(code);
    if (!task) continue;
    const periodEnd = toIso(task.period_end);
    const ws = demoWorkspace(type, {
      legalName: task.legal_name,
      ctTrn: task.ct_trn,
      vatTrn: task.vat_trn,
      clientType: task.client_type,
      legalForm: task.legal_form,
      taxTreatment: task.tax_treatment,
      periodStart: toIso(task.period_start),
      periodEnd,
    });
    const done = recompute(ws, rules, periodEndFor(ws, periodEnd, today), type);
    const calc = await sql.query<{ id: string }>(
      `insert into public.calculations (task_id, type, version, workspace_json, result_json, status, prepared_by)
       values ($1, $2, 1, $3::jsonb, $4::jsonb, 'draft', $5) returning id`,
      [task.id, type, JSON.stringify(ws), JSON.stringify(done.result), task.assignee_id],
    );
    const id = calc.rows[0]?.id;
    for (const l of done.lines) {
      await sql.query(
        `insert into public.calculation_lines (calculation_id, account, label, amount_fils, suggested_treatment, final_treatment, source, edit_reason, excluded, details, sort_order, edited_by)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12)`,
        [id, l.account, l.label, l.amount_fils, l.suggested_treatment, l.final_treatment, l.source, l.edit_reason, l.excluded, JSON.stringify(l.details), l.sort_order, l.edit_reason ? task.assignee_id : null],
      );
    }
  }
}

// [table, column, parent table]: rows attached to demo rows are demo rows too.
const ATTACHED: readonly (readonly [string, string, string])[] = [
  ["client_identity", "client_id", "clients"],
  ["client_contacts", "client_id", "clients"],
  ["client_documents", "client_id", "clients"],
  ["communications", "client_id", "clients"],
  ["recurrences", "client_id", "clients"],
  ["tasks", "client_id", "clients"],
  ["proposals", "client_id", "clients"],
  ["invoices", "client_id", "clients"],
  ["einvoicing_engagements", "client_id", "clients"],
  ["reminders", "client_id", "clients"],
  ["email_outbox", "client_id", "clients"],
  ["client_account_mappings", "client_id", "clients"],
  ["task_checklist", "task_id", "tasks"],
  ["task_comments", "task_id", "tasks"],
  ["reminders", "task_id", "tasks"],
  ["calculations", "task_id", "tasks"],
  ["email_outbox", "task_id", "tasks"],
  ["calculation_lines", "calculation_id", "calculations"],
  ["proposal_lines", "proposal_id", "proposals"],
  ["payments", "invoice_id", "invoices"],
  ["credit_notes", "invoice_id", "invoices"],
  ["reminders", "invoice_id", "invoices"],
  ["notification_reads", "notification_id", "notifications"],
  ["notifications", "task_id", "tasks"],
];

// Children first, so foreign keys are never broken mid-way.
const DELETE_ORDER = [
  "demo_email_outbox",
  "notification_reads",
  "notification_settings",
  "notifications",
  "assistant_turns",
  "reminders",
  "email_outbox",
  "payments",
  "credit_notes",
  "invoices",
  "einvoicing_engagements",
  "calculation_lines",
  "calculations",
  "task_comments",
  "task_checklist",
  "communications",
  "client_documents",
  "tasks",
  "recurrences",
  "proposal_lines",
  "proposals",
  "client_contacts",
  "client_account_mappings",
  "client_identity",
  "clients",
] as const;

/** Thrown when real data points at demo or test data: the reset removes nothing. */
export class RealDataBlocksReset extends Error {
  constructor(public readonly blockers: string[]) {
    super(
      `Real data points at the demo data, so nothing was removed:\n  - ${blockers.join("\n  - ")}\n` +
        `Give it to a real staff member (or, if it is test data, name the client "${TEST_PREFIX}…"), then run the reset again.`,
    );
    this.name = "RealDataBlocksReset";
  }
}

/**
 * Real rows that point at something the reset would remove (a demo login, a demo or test
 * row). Any FK whose target is being removed and whose source row is not.
 */
async function realRowsPointingAtRemoved(sql: SqlClient, userIds: string[]): Promise<string[]> {
  const fks = await sql.query<{ src: string; col: string; dst: string }>(
    `select s.relname as src, a.attname as col, d.relname as dst
     from pg_constraint c
     join pg_class s on s.oid = c.conrelid and s.relnamespace = 'public'::regnamespace
     join pg_class d on d.oid = c.confrelid and d.relnamespace = 'public'::regnamespace
     join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
     where c.contype = 'f' and array_length(c.conkey, 1) = 1 and d.relname = any($1::text[])
     order by 1, 2`,
    [["profiles", ...DELETE_ORDER]],
  );
  const blockers: string[] = [];
  for (const { src, col, dst } of fks.rows) {
    // confirmations of tax rules by a demo Head are cleared below; the registry itself is emptied
    if (dst === "profiles" && (src === "tax_rules" || src === "deadline_rules")) continue;
    // "assigned by" a demo login on a real task is cleared below too
    if (dst === "profiles" && src === "tasks" && col === "assigned_by") continue;
    if (src === "demo_rows") continue;
    const notRemoved = `not exists (select 1 from public.demo_rows r where r.table_name = $1 and r.row_id = t.id)`;
    const res =
      dst === "profiles"
        ? await sql.query<{ n: number }>(`select count(*)::int as n from public."${src}" t where t."${col}" = any($2::uuid[]) and ${notRemoved}`, [src, userIds])
        : await sql.query<{ n: number }>(
            `select count(*)::int as n from public."${src}" t
             where t."${col}" in (select row_id from public.demo_rows where table_name = $2) and ${notRemoved}`,
            [src, dst],
          );
    const n = Number(res.rows[0]?.n ?? 0);
    if (n > 0) blockers.push(`${n} real ${src} row${n === 1 ? "" : "s"} (${col}) ${n === 1 ? "points" : "point"} at ${dst === "profiles" ? "a demo login" : `demo ${dst}`}`);
  }
  return blockers;
}

/**
 * Removes exactly the rows the seed created (listed in demo_rows), the browser tests'
 * [TEST] data, everything attached to either, and their audit history. Returns the demo
 * login ids (for the caller to delete from Supabase Auth) and the stored files of the
 * removed documents (for the caller to delete from storage). Real data is never touched:
 * if any real row points at what would be removed, nothing is removed and it says which.
 * With `dryRun`, it does all of it inside the transaction, reports the counts, and rolls back.
 */
export async function resetDemoData(
  sql: SqlClient,
  options: { dryRun?: boolean } = {},
): Promise<{ userIds: string[]; removed: Record<string, number>; files: string[] }> {
  await sql.query("begin");
  try {
    await sql.query(`select set_config('app.allow_hard_delete', 'on', true)`);
    const users = await sql.query<{ row_id: string }>(`select row_id from public.demo_rows where table_name = 'auth.users'`);
    const userIds = users.rows.map((u) => u.row_id);
    const removed: Record<string, number> = {};

    // The browser tests' data ("[TEST] …" clients, see scripts/lib/test-data.ts) is fake too, and
    // usually belongs to demo logins: it goes with the demo data, with everything attached to it.
    const tests = await sql.query<{ n: number }>(
      `with added as (
         insert into public.demo_rows (table_name, row_id)
         select 'clients', id from public.clients where left(legal_name, ${TEST_PREFIX.length}) = $1
         on conflict (table_name, row_id) do nothing
         returning 1
       ) select count(*)::int as n from added`,
      [TEST_PREFIX],
    );
    removed.test_clients = Number(tests.rows[0]?.n ?? 0);

    // A demo login's own notifications, read receipts, notification settings and chats with the
    // assistant go with the login, and so do the reminders it sent to colleagues.
    if (userIds.length > 0) {
      for (const table of ["notifications", "notification_reads", "notification_settings", "assistant_turns"]) {
        await sql.query(
          `insert into public.demo_rows (table_name, row_id)
           select $1, id from public.${table} where user_id = any($2::uuid[])
           on conflict (table_name, row_id) do nothing`,
          [table, userIds],
        );
      }
      await sql.query(
        `insert into public.demo_rows (table_name, row_id)
         select 'notifications', id from public.notifications where sent_by = any($1::uuid[])
         on conflict (table_name, row_id) do nothing`,
        [userIds],
      );
      // the demo sender's emails to a demo login
      await sql.query(
        `insert into public.demo_rows (table_name, row_id)
         select 'demo_email_outbox', id from public.demo_email_outbox where recipient_id = any($1::uuid[])
         on conflict (table_name, row_id) do nothing`,
        [userIds],
      );
    }

    // Rows added later that hang off demo data (a reminder for a demo task, a
    // read receipt, a task someone created on a demo client...) count as demo too.
    for (let pass = 0; pass < 6; pass++) {
      let added = 0;
      for (const [table, column, parent] of ATTACHED) {
        const res = await sql.query<{ n: number }>(
          `with added as (
             insert into public.demo_rows (table_name, row_id)
             select $1, t.id from public.${table} t
             where t.${column} in (select row_id from public.demo_rows where table_name = $2)
             on conflict (table_name, row_id) do nothing
             returning 1
           ) select count(*)::int as n from added`,
          [table, parent],
        );
        added += Number(res.rows[0]?.n ?? 0);
      }
      if (added === 0) break;
    }

    // Real data still blocks the reset: nothing is removed, and the error says what.
    const blockers = await realRowsPointingAtRemoved(sql, userIds);
    if (blockers.length > 0) throw new RealDataBlocksReset(blockers);

    // Files in storage behind the removed documents (the demo placeholders are removed by folder).
    const stored = await sql.query<{ path: string }>(
      `select file_path as path from public.client_documents
       where id in (select row_id from public.demo_rows where table_name = 'client_documents') and file_path not like 'demo/%'
       union
       select input_file_path from public.calculations
       where id in (select row_id from public.demo_rows where table_name = 'calculations') and input_file_path is not null`,
    );
    const files = stored.rows.map((r) => r.path);

    for (const table of DELETE_ORDER) {
      const res = await sql.query<{ n: number }>(
        `with gone as (
           delete from public.${table} where id in (select row_id from public.demo_rows where table_name = $1) returning 1
         ) select count(*)::int as n from gone`,
        [table],
      );
      removed[table] = Number(res.rows[0]?.n ?? 0);
    }

    // Real rows that only point at a demo login (e.g. a rule a demo Head confirmed)
    if (userIds.length > 0) {
      await sql.query(
        `update public.tax_rules set confirmed_by = null, confirmed_by_tax_team = false, confirmed_at = null where confirmed_by = any($1::uuid[])`,
        [userIds],
      );
      await sql.query(
        `update public.deadline_rules set confirmed_by = null, confirmed_by_tax_team = false, confirmed_at = null where confirmed_by = any($1::uuid[])`,
        [userIds],
      );
      await sql.query(`update public.tasks set assigned_by = null where assigned_by = any($1::uuid[])`, [userIds]);
      const res = await sql.query<{ n: number }>(
        `with gone as (delete from public.profiles where id = any($1::uuid[]) returning 1) select count(*)::int as n from gone`,
        [userIds],
      );
      removed.profiles = Number(res.rows[0]?.n ?? 0);
    }

    // The demo rows' history, including the "delete" entries just written.
    const audit = await sql.query<{ n: number }>(
      `with gone as (
         delete from public.audit_log where entity_id in (select row_id from public.demo_rows) returning 1
       ) select count(*)::int as n from gone`,
    );
    removed.audit_log = Number(audit.rows[0]?.n ?? 0);

    // Put the demo-only settings back to "not set" (unless an Admin changed them since).
    for (const [key, value] of Object.entries(DEMO_SETTINGS)) {
      await sql.query(`update public.settings set value = 'null'::jsonb where key = $1 and value = $2::jsonb`, [
        key,
        JSON.stringify(value),
      ]);
    }
    await sql.query(`update public.settings set value = 'false'::jsonb where key = 'demo_loaded'`);
    await sql.query(`delete from public.demo_rows`);
    // a dry run does everything, reports it, and undoes it
    await sql.query(options.dryRun ? "rollback" : "commit");
    return { userIds, removed, files };
  } catch (error) {
    await sql.query("rollback");
    throw error;
  }
}

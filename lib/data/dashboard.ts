import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { CurrentUser } from "@/lib/auth/session";
import { buildDashboard, lastReminderDay, type DashboardInput } from "@/lib/dashboard/model";
import { loadSettings, loadTaxRules, numberSetting } from "@/lib/data/rules";
import { filterContext, loadTaskRows } from "@/lib/data/tasks";
import { OPEN_STATUSES } from "@/lib/tasks/model";
import { monthGrid } from "@/lib/calendar";
import { dubaiToday } from "@/lib/tax-rules/dates";
import { rowsOf } from "./must";

type One<T> = T | T[] | null;
const one = <T,>(v: One<T>): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

export async function loadDashboard(supabase: SupabaseClient, user: CurrentUser, mine: boolean) {
  // this month's grid (Mon–Sun weeks) for the mini calendar's reminders
  const grid = monthGrid(dubaiToday());
  const [tasks, ctx, rules, settings, clientsRes, commsRes, proposalsRes, invoicesRes, engagementsRes, holidaysRes, remindersRes] = await Promise.all([
    loadTaskRows(supabase, mine ? { assigneeId: user.id } : {}),
    filterContext(supabase),
    loadTaxRules(supabase),
    loadSettings(supabase, ["client_silent_alert_days", "document_expiry_warning_days", "threshold_warning_percent", "proposal_no_reply_days", "invoice_to_raise_alert_days", "holidays_reminder_month_day", "client_missing_docs_reminder_days"]),
    (() => {
      let q = supabase
        .from("clients")
        .select("id, legal_name, status, tax_treatment, vat_trn, trade_license_expiry, emirates_id_expiry, passport_expiry, last_12m_revenue_fils, last_12m_taxable_sales_fils, owner_id")
        .is("archived_at", null)
        .limit(5000);
      if (mine) q = q.eq("owner_id", user.id);
      return q;
    })(),
    supabase.from("communications").select("client_id, at").is("archived_at", null).order("at", { ascending: false }).limit(10000),
    (() => {
      let q = supabase.from("proposals").select("id, ref_no, status, sent_at, created_by, client:clients(legal_name)").is("archived_at", null).limit(2000);
      if (mine) q = q.eq("created_by", user.id);
      return q;
    })(),
    supabase.from("invoices").select("id, status, total_fils, amount_fils, issued_at, raise_from, due_at, client:clients(legal_name, owner_id), payments(amount_fils, paid_at, archived_at)").is("archived_at", null).limit(5000),
    supabase.from("einvoicing_engagements").select("id, client_id, provider_name, revenue_group, asp_appointed_on, client:clients(legal_name, owner_id)").is("archived_at", null),
    supabase.from("public_holidays").select("date").is("archived_at", null).gte("date", `${Number(dubaiToday().slice(0, 4)) + 1}-01-01`).limit(1),
    supabase
      .from("reminders")
      .select("id, scheduled_for, kind, audience, task_id, client_id, invoice_id, client:clients(legal_name, owner_id), task:tasks(assignee_id, client:clients!tasks_client_id_fkey(legal_name))")
      .gte("scheduled_for", grid[0]?.[0] ?? dubaiToday())
      .lte("scheduled_for", grid.at(-1)?.[6] ?? dubaiToday())
      .is("archived_at", null)
      .limit(3000),
  ]);

  const lastContact = new Map<string, string>();
  for (const c of rowsOf(commsRes)) if (!lastContact.has(String(c.client_id))) lastContact.set(String(c.client_id), String(c.at));
  const openClients = new Set(tasks.filter((t) => OPEN_STATUSES.includes(t.status)).map((t) => t.client_id));

  const ownerOk = (owner: unknown) => !mine || owner === user.id;
  const invoices = rowsOf(invoicesRes)
    .map((i) => {
      const client = one(i.client as One<{ legal_name: string; owner_id: string | null }>);
      const pays = ((i.payments as { amount_fils: number; paid_at: string; archived_at: string | null }[] | null) ?? []).filter((p) => !p.archived_at);
      return {
        owner: client?.owner_id ?? null,
        row: {
          id: String(i.id),
          client_name: client?.legal_name ?? "",
          status: String(i.status),
          total_fils: Number(i.total_fils),
          amount_fils: Number(i.amount_fils),
          paid_fils: pays.reduce((s, p) => s + Number(p.amount_fils), 0),
          payments: pays.map((p) => ({ amount_fils: Number(p.amount_fils), paid_at: String(p.paid_at) })),
          issued_at: i.issued_at ? String(i.issued_at) : null,
          raise_from: i.raise_from ? String(i.raise_from) : null,
          due_at: i.due_at ? String(i.due_at) : null,
        },
      };
    })
    .filter((x) => ownerOk(x.owner))
    .map((x) => x.row);

  const input: DashboardInput = {
    ctx,
    tasks,
    clients: rowsOf(clientsRes).map((c) => ({
      id: String(c.id),
      legal_name: String(c.legal_name),
      status: String(c.status),
      tax_treatment: c.tax_treatment ? String(c.tax_treatment) : null,
      vat_trn: c.vat_trn ? String(c.vat_trn) : null,
      trade_license_expiry: c.trade_license_expiry ? String(c.trade_license_expiry) : null,
      emirates_id_expiry: c.emirates_id_expiry ? String(c.emirates_id_expiry) : null,
      passport_expiry: c.passport_expiry ? String(c.passport_expiry) : null,
      last_12m_revenue_fils: c.last_12m_revenue_fils === null ? null : Number(c.last_12m_revenue_fils),
      last_12m_taxable_sales_fils: c.last_12m_taxable_sales_fils === null ? null : Number(c.last_12m_taxable_sales_fils),
      last_contact_at: lastContact.get(String(c.id)) ?? null,
      has_open_work: openClients.has(String(c.id)),
    })),
    proposals: rowsOf(proposalsRes).map((p) => ({
      id: String(p.id),
      ref_no: String(p.ref_no),
      client_name: one(p.client as One<{ legal_name: string }>)?.legal_name ?? "",
      status: String(p.status),
      sent_at: p.sent_at ? String(p.sent_at) : null,
    })),
    invoices,
    engagements: rowsOf(engagementsRes)
      .filter((e) => ownerOk(one(e.client as One<{ owner_id: string | null }>)?.owner_id))
      .map((e) => ({
        id: String(e.id),
        client_id: String(e.client_id),
        client_name: one(e.client as One<{ legal_name: string }>)?.legal_name ?? "",
        provider_name: String(e.provider_name),
        revenue_group: (e.revenue_group as "large" | "small" | "government" | null) ?? null,
        asp_appointed_on: e.asp_appointed_on ? String(e.asp_appointed_on) : null,
      })),
    rules,
    settings: {
      clientSilentDays: numberSetting(settings, "client_silent_alert_days", 14),
      expiryWarningDays: numberSetting(settings, "document_expiry_warning_days", 30),
      thresholdWarningPercent: numberSetting(settings, "threshold_warning_percent", 90),
      proposalNoReplyDays: numberSetting(settings, "proposal_no_reply_days", 14),
      invoiceToRaiseAlertDays: numberSetting(settings, "invoice_to_raise_alert_days", 10),
      holidaysReminderMonthDay: typeof settings.holidays_reminder_month_day === "string" ? settings.holidays_reminder_month_day : "12-01",
      notRespondingAfterDays: lastReminderDay(settings.client_missing_docs_reminder_days),
    },
    reminders: rowsOf(remindersRes)
      .map((r) => {
        const client = one(r.client as One<{ legal_name: string; owner_id: string | null }>);
        const task = one(r.task as One<{ assignee_id: string | null; client: One<{ legal_name: string }> }>);
        return {
          mineOk: !mine || task?.assignee_id === user.id || client?.owner_id === user.id,
          row: {
            id: String(r.id),
            date: String(r.scheduled_for),
            kind: String(r.kind),
            audience: String(r.audience),
            task_id: r.task_id ? String(r.task_id) : null,
            client_id: r.client_id ? String(r.client_id) : null,
            invoice_id: r.invoice_id ? String(r.invoice_id) : null,
            client_name: client?.legal_name ?? one(task?.client ?? null)?.legal_name ?? "",
          },
        };
      })
      .filter((x) => x.mineOk)
      .map((x) => x.row),
    nextYearHolidaysEntered: rowsOf(holidaysRes).length > 0,
    isAdmin: user.role === "admin",
    scopeQuery: mine ? "&mine=1" : "",
  };
  return { dashboard: buildDashboard(input), ctx, tasks };
}

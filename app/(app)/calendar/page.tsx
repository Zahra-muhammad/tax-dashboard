import type { Metadata } from "next";
import Link from "next/link";
import { CalendarBoard } from "@/components/calendar/CalendarBoard";
import { cx, PageHeader } from "@/components/ui/basics";
import { Icon } from "@/components/ui/icons";
import { buildDoneEvents, buildEvents, monthGrid, weekStart } from "@/lib/calendar";
import { getCurrentUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { addDays, addMonths, dubaiToday, formatDate, isIsoDate, isoDate, type IsoDate } from "@/lib/tax-rules/dates";
import { OPEN_TASK_STATUSES } from "@/lib/tasks";
import { rowsOf } from "@/lib/data/must";

export const metadata: Metadata = { title: "Calendar" };

export default async function CalendarPage({ searchParams }: PageProps<"/calendar">) {
  const sp = await searchParams;
  const user = await getCurrentUser();
  const today = dubaiToday();
  const view = sp.view === "week" || sp.view === "list" ? sp.view : "month";
  const anchor: IsoDate = typeof sp.date === "string" && isIsoDate(sp.date) ? sp.date : today;
  const mine = user.role === "staff" || sp.mine === "1";

  const weeks = view === "month" ? monthGrid(anchor) : [Array.from({ length: 7 }, (_, i) => addDays(weekStart(anchor), i))];
  const from = view === "list" ? anchor : (weeks[0]?.[0] ?? anchor);
  const to = view === "list" ? addDays(anchor, 60) : (weeks.at(-1)?.[6] ?? anchor);

  const supabase = await createClient();
  let taskQuery = supabase
    .from("tasks")
    .select("id, status, legal_deadline, fta_query_reply_by, expected_end, client:clients!tasks_client_id_fkey(legal_name), service:services!tasks_service_id_fkey(short_name)")
    .is("archived_at", null)
    .in("status", [...OPEN_TASK_STATUSES])
    .limit(3000);
  if (mine) taskQuery = taskQuery.eq("assignee_id", user.id);
  let clientQuery = supabase.from("clients").select("id, legal_name, trade_license_expiry, emirates_id_expiry, passport_expiry").is("archived_at", null).limit(3000);
  if (mine) clientQuery = clientQuery.eq("owner_id", user.id);
  // finished work for the "Done" list. A task's finishing date is never after its
  // last update, so this only needs the ones updated since the first day on screen.
  let doneQuery = supabase
    .from("tasks")
    .select("id, status, filed_at, closed_at, last_update_at, legal_deadline, client:clients!tasks_client_id_fkey(legal_name), service:services!tasks_service_id_fkey(short_name)")
    .is("archived_at", null)
    .in("status", ["done", "closed"])
    .gte("last_update_at", `${from}T00:00:00+04:00`)
    .limit(3000);
  if (mine) doneQuery = doneQuery.eq("assignee_id", user.id);
  const [tasks, clients, invoices, reminders, doneTasks, payments] = await Promise.all([
    taskQuery,
    clientQuery,
    supabase.from("invoices").select("id, invoice_no, due_at, status, client_id, client:clients(legal_name)").in("status", ["raised", "partly_paid", "overdue"]).is("archived_at", null).limit(3000),
    // the reminders the daily job sent, on the day they went out (grey)
    supabase
      .from("reminders")
      .select("id, scheduled_for, kind, audience, task_id, client_id, invoice_id, client:clients(legal_name), task:tasks(client:clients!tasks_client_id_fkey(legal_name))")
      .gte("scheduled_for", from)
      .lte("scheduled_for", to)
      .is("archived_at", null)
      .limit(3000),
    doneQuery,
    supabase
      .from("payments")
      .select("id, amount_fils, paid_at, invoice:invoices(id, invoice_no, client_id, client:clients(legal_name, archived_at))")
      .gte("paid_at", from)
      .lte("paid_at", to)
      .is("archived_at", null)
      .limit(3000),
  ]);

  const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);
  // "My items": only reminders about my tasks or my clients
  const myTasks = new Set(rowsOf(tasks).map((t) => String(t.id)));
  const myClients = new Set(rowsOf(clients).map((c) => String(c.id)));
  const reminderRows = rowsOf(reminders).filter((r) => !mine || (r.task_id && myTasks.has(String(r.task_id))) || (r.client_id && myClients.has(String(r.client_id))));
  const input = {
    tasks: rowsOf(tasks).map((t) => ({
      id: String(t.id),
      client_name: one(t.client as { legal_name: string } | { legal_name: string }[] | null)?.legal_name ?? "",
      service_name: one(t.service as { short_name: string } | { short_name: string }[] | null)?.short_name ?? "",
      legal_deadline: t.legal_deadline ? String(t.legal_deadline) : null,
      fta_query_reply_by: t.fta_query_reply_by ? String(t.fta_query_reply_by) : null,
      expected_end: t.expected_end ? String(t.expected_end) : null,
      open: true,
    })),
    clients: rowsOf(clients).map((c) => ({
      id: String(c.id),
      legal_name: String(c.legal_name),
      trade_license_expiry: c.trade_license_expiry ? String(c.trade_license_expiry) : null,
      emirates_id_expiry: c.emirates_id_expiry ? String(c.emirates_id_expiry) : null,
      passport_expiry: c.passport_expiry ? String(c.passport_expiry) : null,
    })),
    // "My items": only invoices of my clients
    invoices: rowsOf(invoices)
      .filter((i) => !mine || myClients.has(String(i.client_id)))
      .map((i) => ({
        id: String(i.id),
        client_name: one(i.client as { legal_name: string } | { legal_name: string }[] | null)?.legal_name ?? "",
        invoice_no: i.invoice_no ? String(i.invoice_no) : null,
        due_at: i.due_at ? String(i.due_at) : null,
        open: true,
      })),
    reminders: reminderRows.map((r) => {
      const task = one(r.task as { client: { legal_name: string } | { legal_name: string }[] | null } | { client: { legal_name: string } | { legal_name: string }[] | null }[] | null);
      return {
        id: String(r.id),
        date: String(r.scheduled_for),
        kind: String(r.kind),
        audience: String(r.audience),
        task_id: r.task_id ? String(r.task_id) : null,
        client_id: r.client_id ? String(r.client_id) : null,
        invoice_id: r.invoice_id ? String(r.invoice_id) : null,
        client_name: one(r.client as { legal_name: string } | { legal_name: string }[] | null)?.legal_name ?? one(task?.client ?? null)?.legal_name ?? "",
      };
    }),
  };
  const events = buildEvents(input, from, to);
  // the Overdue list: every open deadline and unpaid invoice whose date has
  // passed, from any date (a return missed last month is still waiting)
  const overdue = buildEvents({ tasks: input.tasks, clients: [], invoices: input.invoices }, isoDate("2000-01-01"), addDays(today, -1)).filter((e) => e.source !== "target");
  type ClientRef = { legal_name: string; archived_at: string | null };
  type InvoiceRef = { id: string; invoice_no: string | null; client_id: string; client: ClientRef | ClientRef[] | null };
  const done = buildDoneEvents(
    {
      tasks: rowsOf(doneTasks).map((t) => ({
        id: String(t.id),
        client_name: one(t.client as { legal_name: string } | { legal_name: string }[] | null)?.legal_name ?? "",
        service_name: one(t.service as { short_name: string } | { short_name: string }[] | null)?.short_name ?? "",
        status: String(t.status),
        filed_at: t.filed_at ? String(t.filed_at) : null,
        closed_at: t.closed_at ? String(t.closed_at) : null,
        last_update_at: String(t.last_update_at),
        legal_deadline: t.legal_deadline ? String(t.legal_deadline) : null,
      })),
      payments: rowsOf(payments).flatMap((p) => {
        const invoice = one(p.invoice as InvoiceRef | InvoiceRef[] | null);
        const payer = one(invoice?.client ?? null);
        // archived clients are left off the calendar, like their deadlines;
        // "My items": only payments from my clients
        if (!invoice || !payer || payer.archived_at || (mine && !myClients.has(String(invoice.client_id)))) return [];
        return [
          {
            id: String(p.id),
            invoice_id: String(invoice.id),
            client_name: payer.legal_name,
            invoice_no: invoice.invoice_no ? String(invoice.invoice_no) : null,
            amount_fils: Number(p.amount_fils),
            paid_at: String(p.paid_at),
          },
        ];
      }),
    },
    from,
    to,
  );

  const step = (dir: 1 | -1) => (view === "month" ? addMonths(anchor, dir) : addDays(anchor, view === "week" ? 7 * dir : 60 * dir));
  const href = (p: Record<string, string>) => `/calendar?${new URLSearchParams({ view, date: anchor, ...(sp.mine === "1" ? { mine: "1" } : {}), ...p }).toString()}`;
  const title =
    view === "month"
      ? new Date(`${anchor.slice(0, 7)}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })
      : from.slice(0, 7) === to.slice(0, 7)
        ? `${Number(from.slice(8, 10))} – ${formatDate(to)}` // "7 – 13 Dec 2026"
        : from.slice(0, 4) === to.slice(0, 4)
          ? `${formatDate(from).slice(0, -5)} – ${formatDate(to)}` // "30 Nov – 6 Dec 2026"
          : `${formatDate(from)} – ${formatDate(to)}`;
  // the white-pill tabs from the design
  const pill = (on: boolean) => cx("flex items-center gap-1.5 rounded-full px-3.5 py-1 text-[12.5px] font-medium transition-colors", on ? "bg-card text-ink shadow-[0_1px_3px_rgba(22,24,29,0.1)]" : "text-muted hover:text-ink");

  return (
    <>
      <PageHeader
        title="Calendar"
        description={mine ? "Deadlines for your tasks and your clients, and the work you've finished." : "Everyone's deadlines, and the work the team has finished."}
        actions={
          <>
            <nav className="inline-flex rounded-full bg-soft p-1" aria-label="View">
              {(["month", "week", "list"] as const).map((v) => (
                <Link key={v} href={href({ view: v })} aria-current={view === v ? "page" : undefined} className={cx(pill(view === v), "capitalize")}>
                  {v}
                </Link>
              ))}
            </nav>
            {user.role !== "staff" ? (
              <nav className="inline-flex rounded-full bg-soft p-1" aria-label="Whose work">
                {(
                  [
                    [false, "Everyone"],
                    [true, "Only mine"],
                  ] as const
                ).map(([onlyMine, label]) => (
                  <Link
                    key={label}
                    href={`/calendar?${new URLSearchParams({ view, date: anchor, ...(onlyMine ? { mine: "1" } : {}) }).toString()}`}
                    aria-current={(sp.mine === "1") === onlyMine ? "page" : undefined}
                    className={pill((sp.mine === "1") === onlyMine)}
                  >
                    <Icon name={onlyMine ? "work" : "team"} size={14} />
                    {label}
                  </Link>
                ))}
              </nav>
            ) : null}
          </>
        }
      />

      <CalendarBoard
        view={view}
        today={today}
        anchor={anchor}
        weeks={weeks}
        events={events}
        overdue={overdue}
        done={done}
        rangeLabel={view === "list" ? `Next 60 days from ${formatDate(anchor)}` : title}
        nav={{ prev: href({ date: step(-1) }), today: href({ date: today }), next: href({ date: step(1) }) }}
      />
    </>
  );
}

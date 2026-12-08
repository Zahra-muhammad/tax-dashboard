import type { Metadata } from "next";
import Link from "next/link";
import { EVENT_KIND } from "@/components/calendar/kinds";
import { Card, cx, EmptyState, PageHeader } from "@/components/ui/basics";
import { buildEvents, monthGrid, weekStart, type CalendarEvent } from "@/lib/calendar";
import { getCurrentUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { addDays, addMonths, dubaiToday, formatDate, isIsoDate, isoDate, type IsoDate } from "@/lib/tax-rules/dates";
import { OPEN_TASK_STATUSES } from "@/lib/tasks";
import { rowsOf } from "@/lib/data/must";

export const metadata: Metadata = { title: "Calendar" };

const KIND = EVENT_KIND;

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function Chip({ e }: { e: CalendarEvent }) {
  return (
    <Link href={e.href} title={e.title} className={cx("block truncate rounded-[6px] px-1.5 py-0.5 text-[11px] leading-tight hover:underline", KIND[e.kind].chip)}>
      {e.title}
    </Link>
  );
}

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
  const [tasks, clients, invoices, reminders] = await Promise.all([
    taskQuery,
    clientQuery,
    supabase.from("invoices").select("id, invoice_no, due_at, status, client:clients(legal_name)").in("status", ["raised", "partly_paid", "overdue"]).is("archived_at", null).limit(3000),
    // the reminders the daily job sent, on the day they went out (grey)
    supabase
      .from("reminders")
      .select("id, scheduled_for, kind, audience, task_id, client_id, invoice_id, client:clients(legal_name), task:tasks(client:clients!tasks_client_id_fkey(legal_name))")
      .gte("scheduled_for", from)
      .lte("scheduled_for", to)
      .is("archived_at", null)
      .limit(3000),
  ]);

  const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);
  // "My items": only reminders about my tasks or my clients
  const myTasks = new Set(rowsOf(tasks).map((t) => String(t.id)));
  const myClients = new Set(rowsOf(clients).map((c) => String(c.id)));
  const reminderRows = rowsOf(reminders).filter((r) => !mine || (r.task_id && myTasks.has(String(r.task_id))) || (r.client_id && myClients.has(String(r.client_id))));
  const events = buildEvents(
    {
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
      invoices: rowsOf(invoices).map((i) => ({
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
    },
    from,
    to,
  );
  const byDate = new Map<string, CalendarEvent[]>();
  for (const e of events) byDate.set(e.date, [...(byDate.get(e.date) ?? []), e]);

  const step = (dir: 1 | -1) => (view === "month" ? addMonths(anchor, dir) : addDays(anchor, view === "week" ? 7 * dir : 60 * dir));
  const href = (p: Record<string, string>) => `/calendar?${new URLSearchParams({ view, date: anchor, ...(sp.mine === "1" ? { mine: "1" } : {}), ...p }).toString()}`;
  const title =
    view === "month"
      ? new Date(`${anchor.slice(0, 7)}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })
      : `${formatDate(from)} – ${formatDate(to)}`;

  return (
    <>
      <PageHeader title="Calendar" description={mine ? "Your tasks and your clients." : "Everyone's deadlines."} />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Link href={href({ date: step(-1) })} className="rounded-[8px] border border-line-strong bg-card px-2.5 py-1 text-[13px]" aria-label="Previous">←</Link>
          <Link href={href({ date: today })} className="rounded-[8px] border border-line-strong bg-card px-2.5 py-1 text-[13px]">Today</Link>
          <Link href={href({ date: step(1) })} className="rounded-[8px] border border-line-strong bg-card px-2.5 py-1 text-[13px]" aria-label="Next">→</Link>
          <span className="ml-2 font-medium">{title}</span>
        </div>
        <div className="flex flex-wrap items-center gap-1 text-[13px]">
          {(["month", "week", "list"] as const).map((v) => (
            <Link key={v} href={href({ view: v })} aria-current={view === v ? "page" : undefined} className={cx("rounded-[8px] px-2.5 py-1 capitalize", view === v ? "bg-card font-medium shadow-[0_0_0_1px_var(--color-line)]" : "text-muted hover:text-ink")}>
              {v}
            </Link>
          ))}
          {user.role !== "staff" ? (
            <Link href={`/calendar?${new URLSearchParams({ view, date: anchor, ...(sp.mine === "1" ? {} : { mine: "1" }) }).toString()}`} className="ml-2 rounded-[8px] px-2.5 py-1 text-muted hover:text-ink">
              {sp.mine === "1" ? "Show everyone" : "Show only mine"}
            </Link>
          ) : null}
        </div>
      </div>
      <div className="mb-3 flex flex-wrap gap-3 text-[12px] text-muted">
        {Object.values(KIND).map((k) => (
          <span key={k.label} className="flex items-center gap-1.5"><span className={cx("size-2 rounded-full", k.dot)} />{k.label}</span>
        ))}
      </div>

      {view === "list" ? (
        <Card>
          {events.length === 0 ? (
            <EmptyState title="Nothing in the next 60 days" />
          ) : (
            <ul className="divide-y divide-divider">
              {[...byDate.entries()].map(([date, list]) => (
                <li key={date} className="grid gap-2 px-5 py-3 sm:grid-cols-[140px_1fr]">
                  <span className={cx("text-[13px] font-medium", date === today && "rounded-full bg-ink px-2 py-0.5 text-white")}>{formatDate(isoDate(date))}</span>
                  <div className="space-y-1">{list.map((e) => <Chip key={`${e.href}${e.title}`} e={e} />)}</div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      ) : (
        <Card className="overflow-x-auto">
          <div className="grid min-w-[760px] grid-cols-7 border-b border-line text-[12px] text-muted">
            {WEEKDAYS.map((d) => <div key={d} className="px-2 py-2">{d}</div>)}
          </div>
          {weeks.map((week) => (
            <div key={week[0]} className="grid min-w-[760px] grid-cols-7 border-b border-line last:border-0">
              {week.map((day) => {
                const list = byDate.get(day) ?? [];
                const outside = view === "month" && day.slice(0, 7) !== anchor.slice(0, 7);
                return (
                  <div key={day} className={cx("space-y-1 border-r border-line p-1.5 last:border-0", view === "week" ? "min-h-64" : "min-h-28", outside && "bg-canvas/60")}>
                    <p className={cx("text-[12px]", day === today ? "inline-flex size-6 items-center justify-center rounded-full bg-ink font-semibold text-white" : outside ? "text-faint" : "text-muted")}>{Number(day.slice(8, 10))}</p>
                    {list.slice(0, view === "week" ? 20 : 4).map((e) => <Chip key={`${e.href}${e.title}`} e={e} />)}
                    {list.length > (view === "week" ? 20 : 4) ? (
                      <Link href={href({ view: "list", date: day })} className="block text-[11px] text-muted hover:underline">+{list.length - (view === "week" ? 20 : 4)} more</Link>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ))}
        </Card>
      )}
    </>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { BulkReassign } from "@/components/team/BulkReassign";
import { Card, CardHeader, cx, EmptyState, NoAccess, PageHeader, Pill } from "@/components/ui/basics";
import { userFor } from "@/lib/auth/session";
import { filterContext } from "@/lib/data/tasks";
import { workTypeOptions } from "@/lib/data/lookups";
import { loadApprovals, loadMonthlyReport, loadPeople, loadTaskRows } from "@/lib/data/team";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { formatAed } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";
import { applyTaskQuery } from "@/lib/tasks/model";
import { toAssignTask } from "@/lib/team/assign";
import { buildWorkload, type WorkloadCell } from "@/lib/team/model";
import { isMonth, shiftMonth, TAXES } from "@/lib/team/report";

export const metadata: Metadata = { title: "Team" };

const KIND = { proposal: { label: "Proposal", tone: "amber" }, calculation: { label: "Calculation", tone: "yellow" }, sign_off: { label: "Sign-off", tone: "grey" } } as const;
const SMALL_BUTTON = "inline-flex h-8 items-center rounded-[8px] border border-line-strong px-2.5 text-[12px] font-medium hover:bg-hover";

function Num({ cell, tone }: { cell: WorkloadCell; tone?: "red" | "amber" }) {
  if (cell.count === 0) return <span className="text-faint">0</span>;
  return (
    <Link href={cell.href} className={cx("font-medium tabular-nums hover:underline", tone === "red" && "text-red-fg", tone === "amber" && "text-amber-fg")}>
      {cell.count}
    </Link>
  );
}

export default async function TeamPage({ searchParams }: PageProps<"/team">) {
  const { allowed } = await userFor("team");
  if (!allowed) return <NoAccess area="Team" who="the Head of department and the Admin" />;
  const sp = await searchParams;
  const supabase = await createClient();
  const [rows, people, ctx, types] = await Promise.all([loadTaskRows(supabase), loadPeople(supabase), filterContext(supabase), workTypeOptions()]);
  const names = new Map(people.map((p) => [p.id, p.full_name]));
  const month = isMonth(sp.month) ? sp.month : ctx.month;
  const [approvals, report] = await Promise.all([loadApprovals(supabase, rows, names), loadMonthlyReport(supabase, month, names)]);
  const workload = buildWorkload(rows, people, ctx);

  const from = typeof sp.from === "string" ? sp.from : (workload[0]?.personId ?? "unassigned");
  const everyone = from === "all";
  const fromRow = everyone ? undefined : (workload.find((w) => (w.personId ?? "unassigned") === from) ?? workload[0]);
  // one type of work, e.g. every open registration (CT and VAT)
  const type = types.find((t) => t.value === sp.type) ?? null;
  const toAssign = applyTaskQuery(rows, { filter: "open", trackerCode: type?.value.slice("type:".length) ?? null }, ctx).filter((t) => everyone || (fromRow?.personId ? t.assignee_id === fromRow.personId : !t.assignee_id));
  const query = (extra: Record<string, string>) => `/team?${new URLSearchParams({ month, from, ...extra }).toString()}`;

  return (
    <>
      <PageHeader title="Team" description="Everyone’s work in one place: who has what, what needs approving, and the monthly report." />

      <div className="space-y-4">
        <Card>
          <CardHeader title="Workload" subtitle="Click a number to see those tasks." />
          {workload.length === 0 ? (
            <EmptyState title="No staff yet">Add staff in Settings → Users &amp; roles.</EmptyState>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-[13px]" data-testid="workload-table">
                <thead>
                  <tr className="border-y border-line text-left text-[12px] text-muted">
                    <th className="px-5 py-2 font-medium">Person</th>
                    <th className="px-3 py-2 text-right font-medium">Open</th>
                    <th className="px-3 py-2 text-right font-medium">Due this week</th>
                    <th className="px-3 py-2 text-right font-medium">Overdue</th>
                    <th className="px-3 py-2 text-right font-medium">Waiting on client</th>
                    <th className="px-3 py-2 text-right font-medium">Filed this month</th>
                    <th className="px-5 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {workload.map((w) => (
                    <tr key={w.personId ?? "unassigned"} className="border-b border-line last:border-0">
                      <td className="px-5 py-2.5">
                        <span className="font-medium">{w.name}</span>
                        {w.role && w.role !== "staff" ? <span className="ml-1.5 text-[12px] text-muted">{w.role === "head" ? "Head" : "Admin"}</span> : null}
                      </td>
                      <td className="px-3 py-2.5 text-right"><Num cell={w.open} /></td>
                      <td className="px-3 py-2.5 text-right"><Num cell={w.dueThisWeek} tone="amber" /></td>
                      <td className="px-3 py-2.5 text-right"><Num cell={w.overdue} tone="red" /></td>
                      <td className="px-3 py-2.5 text-right"><Num cell={w.waitingOnClient} /></td>
                      <td className="px-3 py-2.5 text-right"><Num cell={w.filedThisMonth} /></td>
                      <td className="px-5 py-2.5 text-right">
                        {w.open.count > 0 ? <Link href={`${query({ from: w.personId ?? "unassigned" })}#reassign`} className="text-[12px] font-medium text-azure-strong hover:underline">Reassign</Link> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <div className="grid gap-4 xl:grid-cols-2">
          <Card>
            <CardHeader title={`Approvals queue (${approvals.length})`} subtitle="Proposals below the minimum fee, calculations waiting for review, filings waiting for sign-off." />
            {approvals.length === 0 ? (
              <EmptyState title="Nothing waiting for approval" icon="🎉">All caught up.</EmptyState>
            ) : (
              <ul className="divide-y divide-divider" data-testid="approvals-queue">
                {approvals.map((a) => (
                  <li key={`${a.kind}-${a.id}`} className="flex items-start gap-3 px-5 py-3">
                    <Pill tone={KIND[a.kind].tone}>{KIND[a.kind].label}</Pill>
                    <div className="min-w-0 flex-1">
                      <Link href={a.href} className="block truncate text-[14px] font-medium hover:underline">{a.title}</Link>
                      <p className="text-[12px] text-muted">{a.detail}</p>
                    </div>
                    <span className="hidden shrink-0 text-[12px] text-muted sm:block">{fmtDateTime(a.since)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card id="reassign">
            <CardHeader
              title="Assign work"
              subtitle="Pick tasks, or a whole type of work, then the person who should take them."
            />
            <div className="border-b border-line px-5 py-3">
                <form action="/team" className="flex flex-wrap items-center gap-2">
                  <input type="hidden" name="month" value={month} />
                  <label htmlFor="from" className="sr-only">Tasks of</label>
                  <select id="from" name="from" defaultValue={everyone ? "all" : (fromRow?.personId ?? "unassigned")} className="h-8 max-w-[180px] rounded-[8px] border border-line-strong bg-card px-2 text-[13px]">
                    <option value="all">Everyone</option>
                    {workload.map((w) => <option key={w.personId ?? "unassigned"} value={w.personId ?? "unassigned"}>{w.name} ({w.open.count})</option>)}
                  </select>
                  <label htmlFor="type" className="sr-only">Type of work</label>
                  <select id="type" name="type" defaultValue={type?.value ?? ""} className="h-8 max-w-[220px] rounded-[8px] border border-line-strong bg-card px-2 text-[13px]">
                    <option value="">Any type of work</option>
                    {types.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </select>
                  <button type="submit" className={SMALL_BUTTON}>Show</button>
                </form>
            </div>
            <BulkReassign
              key={`${everyone ? "all" : (fromRow?.personId ?? "unassigned")}-${type?.value ?? ""}`}
              emptyTitle={`No open ${type ? `${type.label.replace(/^All /, "").toLowerCase()} ` : "tasks "}${everyone ? "right now" : `for ${fromRow?.name ?? "this person"}`}`}
              tasks={toAssign.map((t) => ({
                ...toAssignTask(t),
                detail: `${everyone ? `${t.assignee_name ?? "Not assigned"} · ` : ""}${t.stage}${t.status === "waiting_on_client" ? " · waiting on client" : t.status === "with_fta" ? " · with the FTA" : ""}`,
                deadline: t.legal_deadline ? fmtDate(t.legal_deadline) : "No deadline",
                overdue: !!t.legal_deadline && t.legal_deadline < ctx.today,
              }))}
            />
          </Card>
        </div>

        <Card>
          <CardHeader
            title={`Monthly report · ${report.label}`}
            subtitle="Tasks filed per person and per tax; revenue invoiced and received."
            action={
              <div className="flex flex-wrap items-center gap-2">
                <Link href={query({ month: shiftMonth(month, -1) })} className={SMALL_BUTTON} aria-label="Previous month">←</Link>
                <Link href={query({ month: shiftMonth(month, 1) })} className={SMALL_BUTTON} aria-label="Next month">→</Link>
                <a href={`/api/team/report?month=${month}`} className={SMALL_BUTTON}>Excel</a>
                <a href={`/api/team/report?month=${month}&format=pdf`} target="_blank" rel="noreferrer" className={SMALL_BUTTON}>PDF</a>
              </div>
            }
          />
          <div className="grid gap-3 px-5 pb-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ["Tasks filed", String(report.filedTotal)],
              ["Invoiced (before VAT)", formatAed(report.invoiced.amountFils)],
              ["Net of credit notes", formatAed(report.netInvoicedFils)],
              ["Received", formatAed(report.received.totalFils)],
            ].map(([label, value]) => (
              <div key={label} className="rounded-[12px] bg-canvas px-4 py-3">
                <p className="text-[12px] text-muted">{label}</p>
                <p className="mt-0.5 text-[18px] font-semibold tabular-nums">{value}</p>
              </div>
            ))}
          </div>
          {report.filedByPerson.length === 0 ? (
            <EmptyState title={`Nothing filed in ${report.label}`}>Filed tasks appear here once they reach “Filed”.</EmptyState>
          ) : (
            <div className="overflow-x-auto pb-2">
              <table className="w-full min-w-[520px] text-[13px]">
                <thead>
                  <tr className="border-y border-line text-left text-[12px] text-muted">
                    <th className="px-5 py-2 font-medium">Filed by</th>
                    {TAXES.map((t) => <th key={t} className="px-3 py-2 text-right font-medium">{t}</th>)}
                    <th className="px-5 py-2 text-right font-medium">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {report.filedByPerson.map((p) => (
                    <tr key={p.name} className="border-b border-line">
                      <td className="px-5 py-2">{p.name}</td>
                      {TAXES.map((t) => <td key={t} className="px-3 py-2 text-right tabular-nums">{p.byTax[t] || <span className="text-faint">0</span>}</td>)}
                      <td className="px-5 py-2 text-right font-medium tabular-nums">{p.total}</td>
                    </tr>
                  ))}
                  <tr className="font-medium">
                    <td className="px-5 py-2">All</td>
                    {TAXES.map((t) => <td key={t} className="px-3 py-2 text-right tabular-nums">{report.filedByTax[t]}</td>)}
                    <td className="px-5 py-2 text-right tabular-nums">{report.filedTotal}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </>
  );
}

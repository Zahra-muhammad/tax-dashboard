import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { TaskBoard } from "@/components/tasks/TaskBoard";
import { TaskTable } from "@/components/tasks/TaskTable";
import { ButtonLink, Card, CardHeader, cx, EmptyState, PageHeader, TaxDot, type TaxKey } from "@/components/ui/basics";
import { getCurrentUser } from "@/lib/auth/session";
import { loadTaxRules } from "@/lib/data/rules";
import { filterContext, loadTaskRows, unconfirmedRuleKeys } from "@/lib/data/tasks";
import { fmtDate } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { boardGroups } from "@/lib/tasks/board";
import { applyTaskQuery, isTaskFilter } from "@/lib/tasks/model";
import { dubaiToday } from "@/lib/tax-rules/dates";
import { einvoicingDates, type EinvoicingGroup } from "@/lib/tax-rules/einvoicing";
import type { TaxRule } from "@/lib/tax-rules/rules";
import { rowsOf } from "@/lib/data/must";

const TAXES: Record<string, { name: string; tax: TaxKey }> = {
  ct: { name: "Corporate Tax", tax: "CT" },
  vat: { name: "VAT", tax: "VAT" },
  tp: { name: "Transfer Pricing", tax: "TP" },
  einvoicing: { name: "E-invoicing", tax: "EINV" },
  "pillar-two": { name: "Pillar Two", tax: "P2" },
};

export async function generateMetadata({ params }: PageProps<"/services/[tax]">): Promise<Metadata> {
  const { tax } = await params;
  return { title: TAXES[tax]?.name ?? "Services" };
}

export default async function ServicePage({ params, searchParams }: PageProps<"/services/[tax]">) {
  const { tax } = await params;
  const sp = await searchParams;
  const info = TAXES[tax];
  if (!info) notFound();
  await getCurrentUser();

  if (tax === "pillar-two") {
    return (
      <>
        <PageHeader title="Pillar Two" description="UAE Domestic Minimum Top-up Tax (DMTT)." />
        <Card>
          <EmptyState title="On hold" icon="⏸">
            Pillar Two is under review, so its six services are switched off: no tasks or proposals can be created yet. Its rules are stored in
            Settings for when it goes ahead.
          </EmptyState>
        </Card>
        <div className="mt-4 rounded-card border border-line bg-soft p-4 opacity-70" aria-disabled="true" data-testid="pillar-two-card">
          <p className="text-[14px] font-semibold text-ink-2">Pillar Two (DMTT) calculator</p>
          <p className="mt-1 text-[13px] text-muted">Planned. On hold while Pillar Two is under review.</p>
        </div>
      </>
    );
  }

  const supabase = await createClient();
  const view = sp.view === "board" ? "board" : "list";
  const filter = isTaskFilter(sp.filter) ? sp.filter : "open";
  const [rows, ctx, unconfirmed, services, engagements, rules] = await Promise.all([
    loadTaskRows(supabase, { tax: info.tax }),
    filterContext(supabase),
    unconfirmedRuleKeys(supabase),
    supabase.from("services").select("id, code, short_name").eq("tax", info.tax).eq("enabled", true).order("sort_order"),
    info.tax === "EINV"
      ? supabase.from("einvoicing_engagements").select("id, provider_name, status, revenue_group, fee_owed_to_finapt_fils, client:clients(legal_name)").is("archived_at", null)
      : Promise.resolve({ data: null }),
    info.tax === "EINV" ? loadTaxRules(supabase) : Promise.resolve([] as TaxRule[]),
  ]);
  const tasks = applyTaskQuery(rows, { filter }, ctx);
  const engagementRows = z
    .array(z.object({ id: z.string(), provider_name: z.string(), status: z.string(), revenue_group: z.enum(["large", "small", "government"]).nullable(), client: z.object({ legal_name: z.string() }).nullable() }))
    .parse(rowsOf(engagements));
  const byService = rowsOf(services).map((s) => ({ id: String(s.id), code: String(s.code), name: String(s.short_name), tasks: tasks.filter((t) => t.service_id === s.id) }));

  const tabHref = (v: string, f = filter) => `/services/${tax}?view=${v}&filter=${f}`;

  return (
    <>
      <PageHeader
        title={info.name}
        description={`${tasks.length} ${filter === "open" ? "open " : ""}tasks, grouped by service.`}
        actions={
          <>
            {info.tax === "CT" || info.tax === "VAT" ? <ButtonLink href="/calculator" variant="secondary">Quick calculator</ButtonLink> : null}
            <ButtonLink href={`/tasks/new?tax=${info.tax}`} variant="primary">New task</ButtonLink>
          </>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-1 text-[13px]">
        {(["list", "board"] as const).map((v) => (
          <Link key={v} href={tabHref(v)} aria-current={view === v ? "page" : undefined} className={cx("rounded-[8px] px-2.5 py-1", view === v ? "bg-card font-medium shadow-[0_0_0_1px_var(--color-line)]" : "text-muted hover:text-ink")}>
            {v === "list" ? "List" : "Tracker view"}
          </Link>
        ))}
        <span className="mx-2 text-faint">|</span>
        {(["open", "overdue", "due_soon", "done", "all"] as const).map((f) => (
          <Link key={f} href={tabHref(view, f)} aria-current={filter === f ? "page" : undefined} className={cx("rounded-[8px] px-2.5 py-1", filter === f ? "bg-card font-medium shadow-[0_0_0_1px_var(--color-line)]" : "text-muted hover:text-ink")}>
            {{ open: "Open", overdue: "Overdue", due_soon: "Due soon", done: "Done", all: "All" }[f]}
          </Link>
        ))}
      </div>

      {view === "board" ? (
        <Card className="p-4">
          <TaskBoard groups={boardGroups(tasks, ctx.today, "service")} />
        </Card>
      ) : (
        <div className="space-y-5">
          {byService.map((s) => (
            <Card key={s.id}>
              <CardHeader
                title={
                  <span className="flex items-center gap-2">
                    <TaxDot tax={info.tax} />
                    {s.code} {s.name}
                  </span>
                }
                action={<span className="text-[13px] text-muted">{s.tasks.length}</span>}
              />
              <TaskTable tasks={s.tasks} today={ctx.today} unconfirmed={unconfirmed} emptyTitle="Nothing here" />
            </Card>
          ))}
        </div>
      )}

      {engagements.data ? (
        <Card className="mt-5">
          <CardHeader title="Provider engagements" subtitle="FinApt doesn't run e-invoicing; it tracks the fee each provider owes FinApt. Amounts are on the Payments page." />
          {engagementRows.length === 0 ? (
            <EmptyState title="No engagements yet" />
          ) : (
            <ul className="divide-y divide-divider">
              {engagementRows.map((e) => (
                <li key={e.id} className="flex flex-wrap justify-between gap-2 px-5 py-3 text-[13px]">
                  <span>
                    {e.client?.legal_name} · {e.provider_name}
                    <EinvoicingDatesLine group={e.revenue_group} rules={rules} />
                  </span>
                  <span className="text-muted">{e.status.replace(/_/g, " ")}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      ) : null}
    </>
  );
}

/** The client's e-invoicing dates (from the tax rules), so the team can warn them. */
function EinvoicingDatesLine({ group, rules }: { group: EinvoicingGroup | null; rules: TaxRule[] }) {
  const d = einvoicingDates(group, rules, dubaiToday());
  return (
    <span className="block text-[12px] text-muted">
      {d.kind === "dates" ? `Appoint a provider by ${fmtDate(d.appointAspBy)} · go-live ${fmtDate(d.goLive)}` : d.reason}
    </span>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { clientInitials } from "@/components/clients/ClientProfileHeader";
import { ButtonLink, Card, CardHeader, cx, EmptyState, PageHeader, Pill, TaxDot } from "@/components/ui/basics";
import { getCurrentUser } from "@/lib/auth/session";
import { rowsOf } from "@/lib/data/must";
import { loadSettings, numberSetting } from "@/lib/data/rules";
import { dubaiDateOf, fmtDate } from "@/lib/format";
import { formatAed } from "@/lib/money";
import { isProposalTab, PROPOSAL_TABS, proposalGroups, rowDetail, rowStatus, tabCounts, type ProposalRow } from "@/lib/proposals/board";
import { createClient } from "@/lib/supabase/server";
import { dubaiToday } from "@/lib/tax-rules/dates";

export const metadata: Metadata = { title: "Proposals" };

const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

const rowSchema = z.object({
  id: z.string(),
  ref_no: z.string(),
  status: z.string(),
  total_fils: z.coerce.number(),
  created_at: z.string(),
  sent_at: z.string().nullable(),
  accepted_at: z.string().nullable(),
  rejected_at: z.string().nullable(),
  valid_until: z.string().nullable(),
  client: z.union([z.object({ legal_name: z.string() }), z.array(z.object({ legal_name: z.string() }))]).nullable(),
  lines: z
    .array(
      z.object({
        sort_order: z.number().nullable(),
        archived_at: z.string().nullable(),
        service: z.union([z.object({ code: z.string(), tax: z.enum(["CT", "VAT", "TP", "EINV", "P2"]) }), z.array(z.object({ code: z.string(), tax: z.enum(["CT", "VAT", "TP", "EINV", "P2"]) }))]).nullable(),
      }),
    )
    .nullable(),
});

export default async function ProposalsPage({ searchParams }: PageProps<"/proposals">) {
  const sp = await searchParams;
  await getCurrentUser();
  const supabase = await createClient();
  const [proposalsRes, settings] = await Promise.all([
    supabase
      .from("proposals")
      .select("id, ref_no, status, total_fils, created_at, sent_at, accepted_at, rejected_at, valid_until, client:clients(legal_name), lines:proposal_lines(sort_order, archived_at, service:services(code, tax))")
      .is("archived_at", null)
      .order("created_at", { ascending: false })
      .limit(500),
    loadSettings(supabase, ["proposal_no_reply_days"]),
  ]);
  const today = dubaiToday();
  const noReplyDays = numberSetting(settings, "proposal_no_reply_days", 14);
  const rows: ProposalRow[] = z.array(rowSchema).parse(rowsOf(proposalsRes)).map((p) => ({
    id: p.id,
    ref: p.ref_no,
    status: p.status,
    totalFils: p.total_fils,
    client: one(p.client)?.legal_name ?? "",
    createdOn: dubaiDateOf(p.created_at),
    sentOn: p.sent_at ? dubaiDateOf(p.sent_at) : null,
    decidedOn: p.accepted_at ? dubaiDateOf(p.accepted_at) : p.rejected_at ? dubaiDateOf(p.rejected_at) : null,
    validUntil: p.valid_until,
    services: (p.lines ?? [])
      .filter((l) => !l.archived_at)
      .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
      .flatMap((l) => {
        const s = one(l.service);
        return s ? [s] : [];
      }),
  }));

  const tab = isProposalTab(sp.show) ? sp.show : "open";
  const counts = tabCounts(rows);
  const groups = proposalGroups(rows, tab);

  return (
    <>
      <PageHeader
        title="Proposals"
        description="Build a proposal, send it to the client, and follow their answer."
        actions={<ButtonLink href="/proposals/new" variant="primary">New proposal</ButtonLink>}
      />

      <nav aria-label="Show proposals" className="mb-4 inline-flex flex-wrap gap-1 rounded-[10px] bg-soft p-1 text-[13px]">
        {PROPOSAL_TABS.map((t) => (
          <Link
            key={t.key}
            href={t.key === "open" ? "/proposals" : `/proposals?show=${t.key}`}
            aria-current={tab === t.key ? "page" : undefined}
            className={cx("rounded-[8px] px-3 py-1.5", tab === t.key ? "bg-card font-medium text-ink shadow-[0_0_0_1px_var(--color-line)]" : "text-muted hover:text-ink")}
          >
            {t.label} <span className="ml-0.5 text-muted tabular-nums">{counts[t.key]}</span>
          </Link>
        ))}
      </nav>

      {groups.length === 0 ? (
        <Card>
          {tab === "open" ? (
            <EmptyState title="No open proposals">
              Nothing is waiting. <Link href="/proposals/new" className="text-azure-strong underline">Build a new proposal</Link>: it fills itself from the client record and the service settings.
            </EmptyState>
          ) : (
            <EmptyState title="Nothing here yet" />
          )}
        </Card>
      ) : (
        <div className="space-y-4">
          {groups.map((g) => (
            <Card key={g.key} data-testid={`proposals-${g.key}`}>
              <CardHeader
                title={
                  <>
                    {g.title} <span className="ml-1 font-normal text-muted tabular-nums">{g.rows.length}</span>
                  </>
                }
                subtitle={g.hint}
                action={<span className="pt-0.5 text-[13px] whitespace-nowrap text-muted tabular-nums">{formatAed(g.totalFils)}</span>}
              />
              <ul className="divide-y divide-divider">
                {g.rows.map((r) => {
                  const st = rowStatus(r, today, noReplyDays);
                  const shown = r.services.slice(0, 3);
                  return (
                    <li key={r.id}>
                      <Link href={`/proposals/${r.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-hover">
                        <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-azure-soft text-[12px] font-semibold text-azure-strong">
                          {clientInitials(r.client)}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13.5px] font-medium">{r.client}</span>
                          <span className="block truncate text-[12px] text-muted">{rowDetail(r, fmtDate)}</span>
                        </span>
                        <span className="hidden min-w-0 flex-1 flex-wrap gap-1 md:flex">
                          {shown.map((s, i) => (
                            <span key={`${s.code}-${i}`} className="inline-flex items-center gap-1 rounded-full border border-line px-1.5 py-0.5 text-[11.5px] text-muted">
                              <TaxDot tax={s.tax} />
                              {s.code}
                            </span>
                          ))}
                          {r.services.length > shown.length ? <span className="px-1 py-0.5 text-[11.5px] text-muted">+{r.services.length - shown.length}</span> : null}
                        </span>
                        <span className="flex shrink-0 flex-col items-end gap-1 md:w-44">
                          <span className="text-[13.5px] font-semibold tabular-nums">{formatAed(r.totalFils)}</span>
                          <Pill tone={st.tone}>{st.label}</Pill>
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}

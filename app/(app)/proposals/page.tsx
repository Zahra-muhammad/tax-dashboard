import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLink, Card, cx, EmptyState, PageHeader, Pill } from "@/components/ui/basics";
import { PROPOSAL_STATUS } from "@/lib/proposals/status";
import { getCurrentUser } from "@/lib/auth/session";
import { dubaiDateOf, fmtDate } from "@/lib/format";
import { formatAed } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";
import { daysBetween, dubaiToday, isoDate } from "@/lib/tax-rules/dates";

export const metadata: Metadata = { title: "Proposals" };


export default async function ProposalsPage({ searchParams }: PageProps<"/proposals">) {
  const sp = await searchParams;
  await getCurrentUser();
  const supabase = await createClient();
  const { data, error: readError } = await supabase
    .from("proposals")
    .select("id, ref_no, status, total_fils, sent_at, valid_until, payment_term, client:clients(legal_name)")
    .is("archived_at", null)
    .order("created_at", { ascending: false })
    .limit(500);
  if (readError) throw readError; // never show "nothing" because a read failed
  const today = dubaiToday();
  const rows = (data ?? []).map((p) => ({
    id: String(p.id),
    ref: String(p.ref_no),
    status: String(p.status),
    total: Number(p.total_fils),
    client: (Array.isArray(p.client) ? p.client[0] : (p.client as { legal_name: string } | null))?.legal_name ?? "",
    sentDays: p.sent_at ? daysBetween(isoDate(dubaiDateOf(String(p.sent_at))), today) : null,
    validUntil: p.valid_until ? String(p.valid_until) : null,
  }));
  const view = sp.view === "list" ? "list" : "tracker";
  const columns = ["draft", "pending_approval", "sent", "accepted", "rejected", "expired"];

  return (
    <>
      <PageHeader title="Proposals" description="Draft → Sent → Accepted / Rejected / Expired." actions={<ButtonLink href="/proposals/new" variant="primary">New proposal</ButtonLink>} />
      <div className="mb-4 flex gap-1 text-[13px]">
        {(["tracker", "list"] as const).map((v) => (
          <Link key={v} href={`/proposals?view=${v}`} aria-current={view === v ? "page" : undefined} className={cx("rounded-[8px] px-2.5 py-1 capitalize", view === v ? "bg-card font-medium shadow-[0_0_0_1px_var(--color-line)]" : "text-muted hover:text-ink")}>{v}</Link>
        ))}
      </div>
      {rows.length === 0 ? (
        <Card><EmptyState title="No proposals yet">Build one: it fills itself from the client record and the service settings.</EmptyState></Card>
      ) : view === "tracker" ? (
        <div className="flex gap-3 overflow-x-auto pb-2">
          {columns.map((c) => {
            const list = rows.filter((r) => r.status === c);
            return (
              <div key={c} className="w-64 shrink-0 rounded-card border border-line bg-canvas p-2">
                <p className="mb-2 flex justify-between px-1 text-[12px] font-medium">{PROPOSAL_STATUS[c]?.label}<span className="text-muted">{list.length}</span></p>
                <ul className="space-y-2">
                  {list.map((r) => (
                    <li key={r.id}>
                      <Link href={`/proposals/${r.id}`} className="block rounded-[10px] border border-line bg-card p-2.5 hover:border-line-strong">
                        <p className="text-[13px] font-medium">{r.client}</p>
                        <p className="text-[12px] text-muted">{r.ref} · {formatAed(r.total)}</p>
                        {c === "sent" && r.sentDays !== null ? <div className="mt-1.5"><Pill tone={r.sentDays >= 14 ? "amber" : "grey"}>Sent {r.sentDays} days ago</Pill></div> : null}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-[13px]">
              <thead className="border-b border-line text-[12px] text-muted"><tr><th className="px-5 py-2 font-medium">Reference</th><th className="px-3 py-2 font-medium">Client</th><th className="px-3 py-2 font-medium">Status</th><th className="px-3 py-2 font-medium">Valid until</th><th className="px-5 py-2 text-right font-medium">Total</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-b border-line last:border-0">
                    <td className="px-5 py-2.5"><Link href={`/proposals/${r.id}`} className="font-medium hover:underline">{r.ref}</Link></td>
                    <td className="px-3 py-2.5">{r.client}</td>
                    <td className="px-3 py-2.5"><Pill tone={PROPOSAL_STATUS[r.status]?.tone ?? "grey"}>{PROPOSAL_STATUS[r.status]?.label ?? r.status}</Pill></td>
                    <td className="px-3 py-2.5">{fmtDate(r.validUntil)}</td>
                    <td className="px-5 py-2.5 text-right tabular-nums">{formatAed(r.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </>
  );
}

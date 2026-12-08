import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ProposalButtons, WordingForm } from "@/components/proposals/ProposalControls";
import { Card, CardHeader, Pill } from "@/components/ui/basics";
import { FormMessage } from "@/components/ui/form";
import { getCurrentUser } from "@/lib/auth/session";
import { loadFullProposal } from "@/lib/data/proposals";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { formatAed } from "@/lib/money";
import { PAYMENT_TERM_LABELS } from "@/lib/proposals/plan";
import { PROPOSAL_STATUS } from "@/lib/proposals/status";
import { createClient } from "@/lib/supabase/server";
import { formatBasisPoints } from "@/lib/tax-rules/format";
import { rowsOf } from "@/lib/data/must";

export const metadata: Metadata = { title: "Proposal" };

export default async function ProposalPage({ params, searchParams }: PageProps<"/proposals/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  if (!z.uuid().safeParse(id).success) notFound();
  const user = await getCurrentUser();
  const supabase = await createClient();
  const p = await loadFullProposal(supabase, id);
  if (!p) notFound();
  const { data: needs, error: needsError } = await supabase.rpc("proposal_needs_approval", { p_proposal_id: id });
  if (needsError) throw needsError;
  const status = PROPOSAL_STATUS[p.status] ?? { label: p.status, tone: "grey" as const };
  const invoices = p.status === "accepted" ? rowsOf(await supabase.from("invoices").select("id, description, status, total_fils, raise_from").eq("proposal_id", id).is("archived_at", null).order("created_at")) : [];

  return (
    <>
      {sp.renewed === "1" ? <div className="mb-4"><FormMessage tone="success">Next year&apos;s draft was created from the previous proposal.</FormMessage></div> : null}
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[13px] text-muted"><Link href={`/clients/${p.client_id}`} className="hover:underline">{p.client.legal_name}</Link></p>
          <h1 className="text-[22px] font-semibold tracking-tight">{p.ref_no}</h1>
          <div className="mt-1.5 flex flex-wrap gap-2 text-[13px] text-muted">
            <Pill tone={status.tone}>{status.label}</Pill>
            <span>{PAYMENT_TERM_LABELS[p.payment_term]}{p.retainer_frequency ? ` (${p.retainer_frequency})` : ""}</span>
            <span>· Valid until {fmtDate(p.valid_until)}</span>
            {p.sent_at ? <span>· Sent {fmtDateTime(p.sent_at)}</span> : null}
            {p.approved_at ? <span>· Approved {fmtDateTime(p.approved_at)}</span> : null}
          </div>
        </div>
      </div>

      <Card className="mb-5 p-5">
        <ProposalButtons id={id} status={p.status} needsApproval={needs === true} approved={p.approved_by !== null} isHead={user.role !== "staff"} />
        {needs === true && !p.approved_by && p.status === "draft" ? <p className="mt-3 text-[13px] text-amber-fg">A fee is below the minimum, so the Head of department must approve this proposal before it can be sent.</p> : null}
      </Card>

      <div className="grid gap-5 lg:grid-cols-[1.3fr_1fr]">
        <Card>
          <CardHeader title="Services and fees" />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-[13px]">
              <thead className="border-b border-line text-[12px] text-muted"><tr><th className="px-5 py-2 font-medium">Service</th><th className="px-3 py-2 font-medium">Qty</th><th className="px-3 py-2 text-right font-medium">Fee</th><th className="px-5 py-2 text-right font-medium">Amount</th></tr></thead>
              <tbody>
                {p.lines.map((l) => (
                  <tr key={l.id} className="border-b border-line">
                    <td className="px-5 py-2.5">{l.description}<span className="block text-[12px] text-muted">{l.service.code}</span></td>
                    <td className="px-3 py-2.5">{l.quantity}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{formatAed(l.unit_fee_fils)}</td>
                    <td className="px-5 py-2.5 text-right tabular-nums">{formatAed(l.line_total_fils)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr><td colSpan={3} className="px-5 pt-3 text-right text-muted">Fees before VAT</td><td className="px-5 pt-3 text-right tabular-nums">{formatAed(p.subtotal_fils)}</td></tr>
                <tr><td colSpan={3} className="px-5 text-right text-muted">VAT {formatBasisPoints(p.vat_rate_bp)}</td><td className="px-5 text-right tabular-nums">{formatAed(p.vat_fils)}</td></tr>
                <tr><td colSpan={3} className="px-5 pb-4 text-right font-semibold">Total (AED)</td><td className="px-5 pb-4 text-right font-semibold tabular-nums">{formatAed(p.total_fils)}</td></tr>
              </tfoot>
            </table>
          </div>
          {invoices.length ? (
            <div className="border-t border-line">
              <p className="px-5 pt-4 text-[13px] font-medium">Invoice records</p>
              <ul className="divide-y divide-divider">
                {invoices.map((i) => (
                  <li key={String(i.id)} className="flex flex-wrap justify-between gap-2 px-5 py-2.5 text-[13px]">
                    <Link href={`/payments/${String(i.id)}`} className="hover:underline">{String(i.description)}</Link>
                    <span className="flex items-center gap-2">
                      {i.status === "to_raise" ? <Pill tone={i.raise_from ? "amber" : "grey"}>{i.raise_from ? "Ready to raise" : "Waiting for the work"}</Pill> : <Pill>{String(i.status).replace(/_/g, " ")}</Pill>}
                      {formatAed(Number(i.total_fils))}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </Card>

        <Card>
          <CardHeader title="Wording" subtitle={p.status === "draft" || p.status === "pending_approval" ? "Edit any sentence before sending." : "Locked once sent."} />
          <div className="p-5">
            {p.status === "draft" || p.status === "pending_approval" ? (
              <WordingForm id={id} wording={p.wording} services={p.lines.map((l) => ({ code: l.service.code, name: l.service.name }))} />
            ) : (
              <div className="space-y-3 text-[13px]">
                <p>{p.wording.intro}</p>
                <p className="text-muted">{p.wording.payment_terms}</p>
              </div>
            )}
          </div>
        </Card>
      </div>
    </>
  );
}

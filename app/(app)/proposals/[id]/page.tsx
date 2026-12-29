import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { DocumentDetailsForm, DocumentDetailsView, type DocumentDetailsValues } from "@/components/proposals/DocumentDetails";
import { ProposalButtons, WordingForm } from "@/components/proposals/ProposalControls";
import { Card, CardHeader, Pill } from "@/components/ui/basics";
import { FormMessage } from "@/components/ui/form";
import { getCurrentUser } from "@/lib/auth/session";
import { loadFullProposal } from "@/lib/data/proposals";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { formatAed } from "@/lib/money";
import { DEFAULT_TIMELINE, isCtFilingProposal, proposalDocData, resolveDocFields } from "@/lib/proposals/document/data";
import { PAYMENT_TERM_LABELS } from "@/lib/proposals/plan";
import { PROPOSAL_STATUS } from "@/lib/proposals/status";
import { createClient } from "@/lib/supabase/server";
import { dubaiToday } from "@/lib/tax-rules/dates";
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
  const editable = p.status === "draft" || p.status === "pending_approval";
  // every proposal uses the approved design (PDF + PowerPoint; user, 29 Dec 2026); one sent
  // before the design existed has no details and keeps its earlier A4 PDF
  const today = dubaiToday();
  const doc = proposalDocData(p, today);
  const design = editable || doc.ok ? { ready: doc.ok, problems: doc.ok ? [] : doc.problems } : null;
  const ctFiling = isCtFilingProposal(p.lines);
  const docValues = design ? detailsValues(resolveDocFields(p, today)) : null;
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
        <ProposalButtons id={id} status={p.status} needsApproval={needs === true} approved={p.approved_by !== null} isHead={user.role !== "staff"} design={design ? { ready: design.ready } : null} />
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

        <div className="space-y-5">
        {design && docValues ? (
          <Card>
            <CardHeader
              title="Document details"
              subtitle={editable ? "What the PDF and the PowerPoint print for this client. The wording itself is fixed." : "Locked once sent: this is what the client received."}
            />
            <div className="space-y-4 p-5">
              {design.problems.length ? (
                <FormMessage tone="info">
                  <span className="block font-medium text-ink">Before you can download or send it:</span>
                  <ul className="mt-1 list-disc pl-5">{design.problems.map((m) => <li key={m}>{m}</li>)}</ul>
                </FormMessage>
              ) : null}
              {editable ? <DocumentDetailsForm id={id} values={docValues} ctFiling={ctFiling} /> : <DocumentDetailsView values={docValues} ctFiling={ctFiling} />}
            </div>
          </Card>
        ) : null}
        {/* the CT filing wording is fixed; other proposals print each service's scope and the assumptions */}
        {ctFiling && design ? null : (
          <Card>
            <CardHeader
              title="Wording"
              subtitle={editable ? (design ? "Each service's scope and the assumptions, as printed in the PDF and the PowerPoint." : "Edit any sentence before sending.") : "Locked once sent."}
            />
            <div className="p-5">
              {editable ? (
                <WordingForm id={id} wording={p.wording} services={uniqueServices(p.lines)} documentOnly={design !== null} />
              ) : (
                <div className="space-y-3 text-[13px]">
                  <p>{p.wording.intro}</p>
                  <p className="text-muted">{p.wording.payment_terms}</p>
                </div>
              )}
            </div>
          </Card>
        )}
        </div>
      </div>
    </>
  );
}

function detailsValues(f: ReturnType<typeof resolveDocFields>): DocumentDetailsValues {
  return {
    letter_date: f.letter_date ?? "",
    letter_ref: f.letter_ref ?? "",
    licence_authority: f.licence_authority ?? "",
    licence_no: f.licence_no ?? "",
    business_activities: f.business_activities ?? "",
    tax_year: f.tax_year === null ? "" : String(f.tax_year),
    payment_terms_text: f.payment_terms_text ?? "",
    signatory_name: f.signatory_name ?? "",
    signatory_title: f.signatory_title ?? "",
    timeline: f.timeline ?? DEFAULT_TIMELINE,
  };
}

/** Each service once (a VAT return line can come 4 times), in the order of the lines. */
function uniqueServices(lines: { service: { code: string; name: string } }[]): { code: string; name: string }[] {
  const seen = new Map<string, string>();
  for (const l of lines) if (!seen.has(l.service.code)) seen.set(l.service.code, l.service.name);
  return [...seen].map(([code, name]) => ({ code, name }));
}

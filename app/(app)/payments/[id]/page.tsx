import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { SavePdf } from "@/components/payments/SavePdf";
import { CreditNoteForm, NoChargeForm, PaymentForm, RaiseInvoice } from "@/components/payments/PaymentControls";
import { Card, CardHeader, EmptyState, Pill } from "@/components/ui/basics";
import { FormMessage } from "@/components/ui/form";
import { getCurrentUser } from "@/lib/auth/session";
import { loadInvoice } from "@/lib/data/invoices";
import { emailNote } from "@/lib/email/note";
import { emailLive } from "@/lib/env";
import { loadTaxRules } from "@/lib/data/rules";
import { fmtDate } from "@/lib/format";
import { formatAed } from "@/lib/money";
import { issueBlockers, invoiceParties } from "@/lib/payments/parties";
import { canEditInvoice } from "@/lib/payments/manual";
import { INVOICE_STATUS_LABELS, raiseState } from "@/lib/payments/status";
import { createClient } from "@/lib/supabase/server";
import { dubaiToday } from "@/lib/tax-rules/dates";
import { formatBasisPoints } from "@/lib/tax-rules/format";
import { intValue, ruleInForce } from "@/lib/tax-rules/rules";

export const metadata: Metadata = { title: "Invoice" };

export default async function InvoicePage({ params, searchParams }: PageProps<"/payments/[id]">) {
  const { id } = await params;
  const { raised, saved } = await searchParams;
  if (!z.uuid().safeParse(id).success) notFound();
  const user = await getCurrentUser();
  const supabase = await createClient();
  const [inv, rules] = await Promise.all([loadInvoice(supabase, id), loadTaxRules(supabase)]);
  if (!inv) notFound();
  const today = dubaiToday();
  const issueRule = ruleInForce(rules, "vat.tax_invoice.days_after_supply", today);
  const issueDays = issueRule ? intValue(issueRule, "days") : null;
  const rs = raiseState(inv, today, issueDays);
  const outstanding = Math.max(0, inv.total_fils - inv.paid - inv.credited);
  const issued = inv.issued_at !== null;
  // as printed: kept when issued; before that, as they are now
  const parties = invoiceParties(inv);
  const blockers = issued ? [] : issueBlockers(inv);
  const blockerText = blockers.map((b) =>
    b.startsWith("FinApt") ? (
      <>
        {b}{" "}
        {user.role === "admin" ? <Link href="/settings/general" className="underline">Enter them</Link> : "Ask an Admin to enter them."}
      </>
    ) : (
      <>
        {b} <Link href={`/clients/${inv.client_id}/edit`} className="underline">Add it</Link>
      </>
    ),
  );

  return (
    <>
      <div className="mb-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[13px] text-muted"><Link href={`/clients/${inv.client_id}?tab=fees`} className="hover:underline">{inv.client.legal_name}</Link>{inv.proposal ? ` · ${inv.proposal.ref_no}` : ""}</p>
            <h1 className="text-[22px] font-semibold tracking-tight">{inv.invoice_no ?? "Invoice not raised yet"}</h1>
            <div className="mt-1.5 flex flex-wrap gap-2">
              <Pill tone={inv.status === "received" ? "green" : inv.status === "overdue" ? "red" : inv.status === "to_raise" ? "amber" : "grey"}>{INVOICE_STATUS_LABELS[inv.status] ?? inv.status}</Pill>
              {inv.no_charge_reason ? <Pill>{inv.no_charge_reason}</Pill> : null}
            </div>
          </div>
          {issued || inv.status === "to_raise" ? (
            <div className="flex flex-wrap items-center gap-3">
              <a href={`/api/invoices/${id}/pdf`} target="_blank" rel="noreferrer" className="text-[13px] font-medium text-azure-strong hover:underline">Open PDF</a>
              <SavePdf invoiceId={id} no={inv.invoice_no} button />
            </div>
          ) : null}
        </div>
        {saved === "1" && !issued ? (
          <div className="mt-3"><FormMessage tone="success">Saved. Check it below, then press Raise invoice: only then does it get its number and go to the client.</FormMessage></div>
        ) : null}
        {/* just raised (RaiseInvoice sends ?raised=1, or no_email when its email couldn't be prepared) */}
        {issued && (raised === "1" || raised === "no_email") ? (
          <div className="mt-3">
            <FormMessage tone="success">
              {raised === "1"
                ? `Invoice ${inv.invoice_no} raised. ${emailNote("The email with the PDF is on its way to the client.", "save the PDF and send it yourself")}`
                : `Invoice ${inv.invoice_no} raised, but the email couldn't be made (does the client have a contact with an email?). Save the PDF and send it yourself.`}
            </FormMessage>
          </div>
        ) : null}
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.3fr_1fr]">
        <div className="space-y-5">
          <Card>
            <CardHeader title="Invoice" action={canEditInvoice(inv) ? <Link href={`/payments/${id}/edit`} className="text-[13px] font-medium text-azure-strong hover:underline">Change</Link> : undefined} />
            <dl className="grid gap-3 p-5 text-[13px] sm:grid-cols-2" data-testid="invoice-parties">
              <div>
                <dt className="text-muted">From</dt>
                <dd>{parties.supplier.name}<span className="block text-muted">{parties.supplier.address ?? "Address not set"} · TRN {parties.supplier.trn ?? "not set"}</span></dd>
              </div>
              <div>
                <dt className="text-muted">To</dt>
                <dd>{parties.customer.name}<span className="block text-muted">{parties.customer.address ?? "Address not on the client record"}{parties.customer.trn ? ` · TRN ${parties.customer.trn}` : " · not VAT registered"}</span></dd>
              </div>
              <div className="sm:col-span-2"><dt className="text-muted">Description</dt><dd>{inv.description}</dd></div>
              <div><dt className="text-muted">Issue date</dt><dd>{fmtDate(inv.issued_at)}</dd></div>
              <div><dt className="text-muted">Date of supply</dt><dd>{fmtDate(inv.date_of_supply)}</dd></div>
              <div><dt className="text-muted">Due date</dt><dd>{fmtDate(inv.due_at)}</dd></div>
              <div><dt className="text-muted">E-invoicing</dt><dd>{inv.einvoice_status === "not_applicable" ? "Not yet required" : inv.einvoice_status}</dd></div>
            </dl>
            <div className="border-t border-line px-5 py-4 text-[13px]">
              <div className="flex justify-between"><span className="text-muted">Amount before VAT</span><span className="tabular-nums">{formatAed(inv.amount_fils)}</span></div>
              <div className="flex justify-between"><span className="text-muted">VAT {formatBasisPoints(inv.vat_rate_bp)}</span><span className="tabular-nums">{formatAed(inv.vat_fils)}</span></div>
              <div className="flex justify-between font-semibold"><span>Total</span><span className="tabular-nums">{formatAed(inv.total_fils)}</span></div>
              {issued ? <div className="mt-2 flex justify-between"><span className="text-muted">Paid / credited / outstanding</span><span className="tabular-nums">{formatAed(inv.paid)} / {formatAed(inv.credited)} / {formatAed(outstanding)}</span></div> : null}
            </div>
          </Card>

          {inv.status === "to_raise" ? (
            <Card>
              <CardHeader title={rs.canRaise ? "Raise invoice" : "Not ready to raise yet"} subtitle={rs.canRaise ? `It gets the next invoice number (no gaps)${emailLive() ? " and is emailed to the client with the PDF" : ". Emails are switched off: save the PDF and send it yourself"}.` : `Waiting for ${rs.waitingFor}${inv.raise_from && inv.raise_from > today ? ` (${fmtDate(inv.raise_from)})` : ""}.`} />
              <div className="space-y-4 p-5">
                {rs.canRaise ? <RaiseInvoice id={id} defaultSupply={inv.date_of_supply ?? inv.raise_from ?? today} today={today} issueDays={issueDays} blockers={blockerText} /> : null}
                <NoChargeForm id={id} />
              </div>
            </Card>
          ) : null}

          {issued ? (
            <Card>
              <CardHeader title="Payments" />
              {inv.payments.length === 0 ? <EmptyState title="No payments yet" /> : (
                <ul className="divide-y divide-divider">
                  {inv.payments.map((p) => (
                    <li key={p.id} className="flex justify-between px-5 py-2.5 text-[13px]">
                      <span>{fmtDate(p.paid_at)} · {p.method.replace(/_/g, " ")}{p.reference ? ` · ${p.reference}` : ""}{p.receipt_path ? " · receipt on file" : ""}</span>
                      <span className="tabular-nums">{formatAed(p.amount_fils)}</span>
                    </li>
                  ))}
                </ul>
              )}
              {outstanding > 0 ? <div className="border-t border-line p-5"><PaymentForm invoiceId={id} clientId={inv.client_id} outstanding={formatAed(outstanding)} /></div> : null}
            </Card>
          ) : null}
        </div>

        {issued ? (
          <Card className="h-fit">
            <CardHeader title="Credit notes" subtitle="An issued invoice is never edited: mistakes are fixed with a tax credit note." />
            {inv.creditNotes.length === 0 ? <EmptyState title="None" /> : (
              <ul className="divide-y divide-divider">
                {inv.creditNotes.map((c) => (
                  <li key={c.id} className="px-5 py-2.5 text-[13px]">
                    <a href={`/api/invoices/${id}/pdf?credit_note=${c.id}`} target="_blank" rel="noreferrer" className="font-medium underline">{c.credit_note_no}</a> · {formatAed(c.total_fils)} · <SavePdf invoiceId={id} no={c.credit_note_no} creditNoteId={c.id} />
                    <p className="text-muted">{c.reason}</p>
                  </li>
                ))}
              </ul>
            )}
            {user.role !== "staff" && outstanding > 0 ? <div className="border-t border-line p-5"><CreditNoteForm invoiceId={id} /></div> : null}
          </Card>
        ) : null}
      </div>
    </>
  );
}

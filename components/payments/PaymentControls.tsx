"use client";

import { useRouter } from "next/navigation";
import { useActionState, useState, useTransition, type ReactNode } from "react";
import { creditNoteAction, noChargeAction, raiseInvoiceAction, recordPaymentAction, type PayState } from "@/app/(app)/payments/actions";
import { uploadDocument } from "@/components/documents/upload";
import { Button } from "@/components/ui/basics";
import { Field, FormMessage, Input, Select } from "@/components/ui/form";
import { addDays, formatDate, isIsoDate } from "@/lib/tax-rules/dates";

/**
 * "Raise invoice". The law allows `issueDays` days (rule vat.tax_invoice.days_after_supply)
 * from the date of supply; past that it can still be raised (it must be), with a warning.
 * Blocked while FinApt's or the client's details the tax invoice needs are missing.
 */
export function RaiseInvoice({ id, defaultSupply, today, issueDays, blockers }: { id: string; defaultSupply: string; today: string; issueDays: number | null; blockers: ReactNode[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [supply, setSupply] = useState(defaultSupply);
  const [msg, setMsg] = useState<PayState | null>(null);
  const issueBy = issueDays !== null && isIsoDate(supply) ? addDays(supply, issueDays) : null;
  const late = issueBy !== null && issueBy < today;
  return (
    <div className="space-y-3">
      {blockers.length > 0 ? (
        <div className="rounded-[10px] bg-amber-bg px-3.5 py-2.5 text-[13px] text-amber-fg" data-testid="raise-blockers">
          <p className="font-medium">A tax invoice needs these before it can be raised:</p>
          <ul className="mt-1 list-disc pl-5">{blockers.map((b, i) => <li key={i}>{b}</li>)}</ul>
        </div>
      ) : null}
      <div className="flex flex-wrap items-end gap-2">
        <Field
          label="Date of supply"
          htmlFor="supply"
          hint={issueBy && !late ? `A tax invoice must be issued within ${issueDays} days of supply (by ${formatDate(issueBy)}).` : undefined}
        >
          <Input id="supply" type="date" value={supply} max={today} onChange={(e) => setSupply(e.target.value)} className="w-44" />
        </Field>
        <Button type="button" disabled={pending || blockers.length > 0} onClick={() =>
            start(async () => {
              const res = await raiseInvoiceAction(id, supply);
              // once raised, this box goes away with the reload: the page shows the message (?raised=)
              if (res.ok) router.replace(`/payments/${id}?raised=${res.emailFailed ? "no_email" : "1"}`, { scroll: false });
              else {
                setMsg(res);
                router.refresh();
              }
            })
          }
        >
          {pending ? "Raising…" : "Raise invoice"}
        </Button>
      </div>
      {late && issueBy ? (
        <FormMessage tone="error">
          Late: the law allows {issueDays} days from the date of supply, so this should have been issued by {formatDate(issueBy)}. Raise it now.
        </FormMessage>
      ) : null}
      {msg?.error ? <FormMessage tone="error">{msg.error}</FormMessage> : null}
      {msg?.ok ? <FormMessage tone="success">{msg.message}</FormMessage> : null}
    </div>
  );
}

export function NoChargeForm({ id }: { id: string }) {
  const [state, action, pending] = useActionState<PayState, FormData>(noChargeAction, {});
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="id" value={id} />
      <Field label="Or: no charge" htmlFor="reason" error={state.error}>
        <Input id="reason" name="reason" placeholder="e.g. Covered by the CSP package" className="w-72" />
      </Field>
      <Button type="submit" variant="secondary" disabled={pending}>Mark no charge</Button>
    </form>
  );
}

export function PaymentForm({ invoiceId, clientId, outstanding }: { invoiceId: string; clientId: string; outstanding: string }) {
  const [state, action, pending] = useActionState<PayState, FormData>(recordPaymentAction, {});
  const [receiptId, setReceiptId] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2" noValidate>
      <input type="hidden" name="invoice_id" value={invoiceId} />
      <input type="hidden" name="receipt_document_id" value={receiptId} />
      {state.error ? <div className="sm:col-span-2"><FormMessage tone="error">{state.error}</FormMessage></div> : null}
      {state.ok ? <div className="sm:col-span-2"><FormMessage tone="success">{state.message}</FormMessage></div> : null}
      <Field label="Amount received (AED)" htmlFor="amount" hint={`Outstanding: ${outstanding}. Partial payments are fine.`}><Input id="amount" name="amount" inputMode="decimal" /></Field>
      <Field label="Date received" htmlFor="paid_at"><Input id="paid_at" name="paid_at" type="date" defaultValue={new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dubai" }).format(new Date())} /></Field>
      <Field label="Method" htmlFor="method">
        <Select id="method" name="method" defaultValue="bank_transfer">
          <option value="bank_transfer">Bank transfer</option><option value="cheque">Cheque</option><option value="cash">Cash</option><option value="card">Card</option><option value="other">Other</option>
        </Select>
      </Field>
      <Field label="Reference" htmlFor="reference"><Input id="reference" name="reference" /></Field>
      <Field label="Receipt (optional)" htmlFor="receipt" error={uploadError ?? undefined} hint={receiptId ? "Receipt uploaded." : undefined}>
        <Input
          id="receipt"
          type="file"
          className="pt-1.5"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            setUploading(true);
            setUploadError(null);
            const r = await uploadDocument(file, { clientId, docType: "Other" });
            setUploading(false);
            if ("error" in r) setUploadError(r.error);
            else setReceiptId(r.id);
          }}
        />
      </Field>
      <div className="sm:col-span-2"><Button type="submit" disabled={pending || uploading}>{pending ? "Saving…" : "Record payment"}</Button></div>
    </form>
  );
}

export function CreditNoteForm({ invoiceId }: { invoiceId: string }) {
  const [state, action, pending] = useActionState<PayState, FormData>(creditNoteAction, {});
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2" noValidate>
      <input type="hidden" name="invoice_id" value={invoiceId} />
      {state.error ? <div className="sm:col-span-2"><FormMessage tone="error">{state.error}</FormMessage></div> : null}
      {state.ok ? <div className="sm:col-span-2"><FormMessage tone="success">{state.message}</FormMessage></div> : null}
      <Field label="Amount to credit, before VAT (AED)" htmlFor="cn-amount"><Input id="cn-amount" name="amount" inputMode="decimal" /></Field>
      <Field label="Reason" htmlFor="cn-reason"><Input id="cn-reason" name="reason" /></Field>
      <div className="sm:col-span-2"><Button type="submit" variant="secondary" disabled={pending}>Issue credit note</Button></div>
    </form>
  );
}

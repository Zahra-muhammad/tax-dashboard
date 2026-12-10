"use client";

import Link from "next/link";
import { useActionState, useEffect, useState, useTransition } from "react";
import { invoiceContextAction, saveManualInvoiceAction, type InvoiceContext, type InvoiceFormState } from "@/app/(app)/payments/actions";
import { Button, ButtonLink } from "@/components/ui/basics";
import { Field, FormMessage, Input, Select } from "@/components/ui/form";
import { formatAed, parseAedToFils, vatHalfUp } from "@/lib/money";

export interface InvoiceFormValues {
  id: string | null;
  clientId: string;
  taskId: string;
  description: string;
  amount: string;
  dateOfSupply: string;
  raiseFrom: string;
}

/** A person's own invoice. Saving doesn't issue it: the next page shows it, then "Raise invoice" gives it its number. */
export function InvoiceForm({ clients, values, vatRateBp, today }: { clients: { value: string; label: string }[]; values: InvoiceFormValues; vatRateBp: number; today: string }) {
  const [state, action, pending] = useActionState<InvoiceFormState, FormData>(saveManualInvoiceAction, {});
  const [clientId, setClientId] = useState(values.clientId);
  const [taskId, setTaskId] = useState(values.taskId);
  const [description, setDescription] = useState(values.description);
  const [amount, setAmount] = useState(values.amount);
  const [supply, setSupply] = useState(values.dateOfSupply);
  const [raiseFrom, setRaiseFrom] = useState(values.raiseFrom);
  const [context, setContext] = useState<InvoiceContext | null>(null);
  const [loading, start] = useTransition();

  useEffect(() => {
    if (!clientId) return;
    start(async () => setContext(await invoiceContextAction(clientId)));
  }, [clientId]);

  const err = state.fieldErrors ?? {};
  const fils = parseAedToFils(amount);
  const net = fils !== null && fils > 0 ? fils : null;
  const vat = net !== null ? vatHalfUp(net, vatRateBp) : null;
  const tasks = clientId ? (context?.tasks ?? []) : [];
  const waiting = clientId ? (context?.waiting ?? []).filter((w) => w.id !== values.id) : [];

  return (
    <form action={action} className="grid gap-4 sm:grid-cols-2" noValidate data-testid="invoice-form">
      {values.id ? <input type="hidden" name="id" value={values.id} /> : null}
      {state.error ? <div className="sm:col-span-2"><FormMessage tone="error">{state.error}</FormMessage></div> : null}

      <Field label="Client" htmlFor="client_id" error={err.client_id}>
        <Select
          id="client_id"
          name="client_id"
          value={clientId}
          onChange={(e) => {
            setClientId(e.target.value);
            setTaskId("");
            setContext(null);
          }}
        >
          <option value="">Choose a client</option>
          {clients.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
        </Select>
      </Field>
      <Field label="For which work (optional)" htmlFor="task_id" error={err.task_id} hint={loading ? "Looking up the client's work…" : "Links the invoice to the work, so it shows as billed."}>
        <Select
          id="task_id"
          name="task_id"
          value={taskId}
          disabled={!clientId}
          onChange={(e) => {
            setTaskId(e.target.value);
            const task = tasks.find((t) => t.id === e.target.value);
            // a first wording from the work; never over something the person typed
            if (task && !description.trim()) setDescription(task.label);
          }}
        >
          <option value="">Not linked to a task</option>
          {taskId && !tasks.some((t) => t.id === taskId) ? <option value={taskId}>The work chosen before</option> : null}
          {tasks.map((t) => <option key={t.id} value={t.id}>{t.label}{t.billed ? " (already has an invoice)" : ""}</option>)}
        </Select>
      </Field>

      {waiting.length > 0 ? (
        <div className="rounded-[10px] bg-amber-bg px-3.5 py-2.5 text-[13px] text-amber-fg sm:col-span-2" data-testid="invoice-waiting">
          <p className="font-medium">This client already has {waiting.length === 1 ? "an invoice" : `${waiting.length} invoices`} waiting to be raised. Check you aren&apos;t billing the same work twice:</p>
          <ul className="mt-1 list-disc pl-5">
            {waiting.slice(0, 5).map((w) => <li key={w.id}><Link href={`/payments/${w.id}`} className="underline">{w.description}</Link> · {w.total}</li>)}
            {waiting.length > 5 ? <li>and {waiting.length - 5} more</li> : null}
          </ul>
        </div>
      ) : null}

      <div className="sm:col-span-2">
        <Field label="What the invoice is for" htmlFor="description" hint="The client sees these words on the invoice." error={err.description}>
          <textarea
            id="description"
            name="description"
            rows={2}
            maxLength={500}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="e.g. VAT advice, October 2026"
            className="w-full rounded-[10px] border border-line-strong bg-card p-3 text-[13.5px] placeholder:text-faint focus:border-ink focus:outline-none"
          />
        </Field>
      </div>

      <Field label="Amount before VAT (AED)" htmlFor="amount" error={err.amount}>
        <Input id="amount" name="amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="e.g. 3,500" />
      </Field>
      <div className="rounded-[10px] border border-line bg-canvas px-4 py-3 text-[13px] tabular-nums" aria-live="polite" data-testid="invoice-total">
        <div className="flex justify-between"><span className="text-muted">VAT {vatRateBp / 100}%</span><span>{vat !== null ? formatAed(vat) : "—"}</span></div>
        <div className="mt-1 flex justify-between font-semibold"><span>Total</span><span>{net !== null && vat !== null ? formatAed(net + vat) : "—"}</span></div>
      </div>

      <Field label="Date of supply" htmlFor="date_of_supply" hint="The day the work was done or delivered." error={err.date_of_supply}>
        <Input id="date_of_supply" name="date_of_supply" type="date" max={today} value={supply} onChange={(e) => setSupply(e.target.value)} />
      </Field>
      <Field label="Raise it from" htmlFor="raise_from" hint="Today, or a later date if it shouldn't go out yet." error={err.raise_from}>
        <Input id="raise_from" name="raise_from" type="date" value={raiseFrom} onChange={(e) => setRaiseFrom(e.target.value)} />
      </Field>

      <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
        <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save and check"}</Button>
        <ButtonLink href={values.id ? `/payments/${values.id}` : "/payments"} variant="secondary">Cancel</ButtonLink>
        <p className="text-[12px] text-muted">Nothing goes to the client yet. You check it on the next page, then press Raise invoice.</p>
      </div>
    </form>
  );
}

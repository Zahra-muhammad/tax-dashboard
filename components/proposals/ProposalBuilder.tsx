"use client";

import { useActionState, useMemo, useState } from "react";
import { saveProposalAction, type ProposalState } from "@/app/(app)/proposals/actions";
import { Button, Card, CardHeader, Pill, TaxDot, type TaxKey } from "@/components/ui/basics";
import { Field, FormMessage, Input, Select } from "@/components/ui/form";
import { formatAed, parseAedToFils } from "@/lib/money";
import { PAYMENT_TERM_LABELS, proposalTotals, type PaymentTerm } from "@/lib/proposals/plan";
import { formatBasisPoints } from "@/lib/tax-rules/format";

interface ServiceOpt {
  id: string;
  code: string;
  name: string;
  tax: TaxKey;
  default_fee_fils: number | null;
}

interface Line {
  service_id: string;
  quantity: number;
  fee_aed: string;
  description: string;
}

export interface BuilderInitial {
  id: string;
  client_id: string;
  payment_term: PaymentTerm;
  retainer_frequency: "monthly" | "quarterly" | null;
  valid_until: string;
  lines: Line[];
}

const aed = (fils: number | null) => (fils === null ? "" : String(fils / 100));

export function ProposalBuilder({
  clients,
  services,
  bundles,
  vatRateBp,
  minFeeFils,
  defaultValidUntil,
  defaultClient,
  initial,
  preset,
}: {
  clients: { value: string; label: string }[];
  services: ServiceOpt[];
  bundles: { id: string; name: string; items: { service_id: string; quantity: number }[] }[];
  vatRateBp: number;
  minFeeFils: number | null;
  defaultValidUntil: string;
  defaultClient?: string;
  initial?: BuilderInitial;
  /** services already chosen (ticked on "Add client"), with their default fees */
  preset?: { service_id: string; quantity: number }[];
}) {
  const [state, action, pending] = useActionState<ProposalState, FormData>(saveProposalAction, {});
  const [clientMode, setClientMode] = useState<"existing" | "new">(defaultClient || initial ? "existing" : "existing");
  const [lines, setLines] = useState<Line[]>(
    () =>
      initial?.lines ??
      (preset ?? []).flatMap((p) => {
        const s = services.find((x) => x.id === p.service_id);
        return s ? [{ service_id: s.id, quantity: p.quantity, fee_aed: aed(s.default_fee_fils), description: s.name }] : [];
      }),
  );
  const [term, setTerm] = useState<PaymentTerm>(initial?.payment_term ?? "on_submission");
  const byId = useMemo(() => new Map(services.map((s) => [s.id, s])), [services]);

  const priced = lines.map((l) => ({ quantity: l.quantity, unit_fee_fils: parseAedToFils(l.fee_aed) ?? 0, bad: parseAedToFils(l.fee_aed) === null }));
  const totals = proposalTotals(priced, vatRateBp);
  const lowFee = minFeeFils !== null && priced.some((p) => p.unit_fee_fils < minFeeFils);

  const addService = (serviceId: string, quantity = 1) => {
    const s = byId.get(serviceId);
    if (!s) return;
    setLines((ls) => {
      const existing = ls.findIndex((l) => l.service_id === serviceId);
      if (existing >= 0) return ls.map((l, i) => (i === existing ? { ...l, quantity: l.quantity + quantity } : l));
      return [...ls, { service_id: serviceId, quantity, fee_aed: aed(s.default_fee_fils), description: s.name }];
    });
  };

  return (
    <form action={action} className="space-y-5">
      {initial ? <input type="hidden" name="id" value={initial.id} /> : null}
      <input type="hidden" name="lines" value={JSON.stringify(lines)} />
      {state.error ? <FormMessage tone="error">{state.error}</FormMessage> : null}

      <Card>
        <CardHeader title="1. Client" />
        <div className="space-y-3 p-5">
          <div className="flex gap-4 text-[13px]">
            <label className="flex items-center gap-2"><input type="radio" checked={clientMode === "existing"} onChange={() => setClientMode("existing")} /> Existing client</label>
            {!initial ? <label className="flex items-center gap-2"><input type="radio" checked={clientMode === "new"} onChange={() => setClientMode("new")} /> New client (saved to Clients)</label> : null}
          </div>
          {clientMode === "existing" ? (
            <Select name="client_id" defaultValue={initial?.client_id ?? defaultClient ?? ""} aria-label="Client">
              <option value="">Choose a client</option>
              {clients.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </Select>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Legal name" htmlFor="new_client_name"><Input id="new_client_name" name="new_client_name" /></Field>
              <Field label="Contact email" htmlFor="new_client_email"><Input id="new_client_email" name="new_client_email" type="email" /></Field>
              <Field label="CT TRN (if any)" htmlFor="new_client_trn"><Input id="new_client_trn" name="new_client_trn" /></Field>
              <Field label="Address" htmlFor="new_client_address"><Input id="new_client_address" name="new_client_address" /></Field>
            </div>
          )}
        </div>
      </Card>

      <Card>
        <CardHeader title="2. Services" subtitle="Tick services, or start from a bundle. Pillar Two is on hold and not offered." />
        <div className="space-y-4 p-5">
          {bundles.length ? (
            <div className="flex flex-wrap gap-2">
              {bundles.map((b) => (
                <Button key={b.id} type="button" variant="secondary" onClick={() => b.items.forEach((i) => addService(i.service_id, i.quantity))}>+ {b.name}</Button>
              ))}
            </div>
          ) : null}
          <div className="grid gap-1.5 sm:grid-cols-2">
            {services.map((s) => {
              const on = lines.some((l) => l.service_id === s.id);
              return (
                <label key={s.id} className="flex items-center gap-2 text-[13px]">
                  <input type="checkbox" checked={on} onChange={(e) => (e.target.checked ? addService(s.id) : setLines((ls) => ls.filter((l) => l.service_id !== s.id)))} />
                  <TaxDot tax={s.tax} />
                  {s.code} {s.name}
                </label>
              );
            })}
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader title="3. Fees" subtitle="Default fees come from Settings. Change any of them here." />
        {lines.length === 0 ? (
          <p className="p-5 text-[13px] text-muted">Tick at least one service above.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-[13px]">
              <thead className="border-b border-line text-[12px] text-muted">
                <tr><th className="px-5 py-2 font-medium">Description (as it appears on the proposal)</th><th className="w-24 px-3 py-2 font-medium">Qty</th><th className="w-36 px-3 py-2 font-medium">Fee (AED)</th><th className="w-32 px-5 py-2 text-right font-medium">Amount</th></tr>
              </thead>
              <tbody>
                {lines.map((l, i) => {
                  const p = priced[i];
                  return (
                    <tr key={l.service_id} className="border-b border-line">
                      <td className="px-5 py-2"><Input aria-label="Description" value={l.description} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))} /></td>
                      <td className="px-3 py-2"><Input aria-label="Quantity" inputMode="numeric" value={l.quantity} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, quantity: Math.max(1, Math.min(120, Number(e.target.value) || 1)) } : x)))} /></td>
                      <td className="px-3 py-2">
                        <Input aria-label="Fee in AED" inputMode="decimal" value={l.fee_aed} placeholder="0" onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, fee_aed: e.target.value } : x)))} />
                        {p?.bad ? <span className="text-[11px] text-red-fg">Enter an amount</span> : minFeeFils !== null && p && p.unit_fee_fils < minFeeFils ? <span className="text-[11px] text-amber-fg">Below the minimum</span> : null}
                      </td>
                      <td className="px-5 py-2 text-right tabular-nums">{formatAed((p?.unit_fee_fils ?? 0) * l.quantity)}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="text-[13px]">
                <tr><td colSpan={3} className="px-5 pt-3 text-right text-muted">Fees before VAT</td><td className="px-5 pt-3 text-right tabular-nums">{formatAed(totals.subtotal)}</td></tr>
                <tr><td colSpan={3} className="px-5 text-right text-muted">VAT {formatBasisPoints(vatRateBp)}</td><td className="px-5 text-right tabular-nums">{formatAed(totals.vat)}</td></tr>
                <tr><td colSpan={3} className="px-5 pb-4 text-right font-semibold">Total</td><td className="px-5 pb-4 text-right font-semibold tabular-nums">{formatAed(totals.total)}</td></tr>
              </tfoot>
            </table>
          </div>
        )}
        {lowFee ? <div className="px-5 pb-4"><Pill tone="amber">A fee is below the minimum: the Head of department must approve this proposal before it is sent.</Pill></div> : null}
      </Card>

      <Card>
        <CardHeader title="4. Payment term and validity" />
        <div className="grid gap-4 p-5 sm:grid-cols-3">
          <Field label="Payment term" htmlFor="payment_term">
            <Select id="payment_term" name="payment_term" value={term} onChange={(e) => setTerm(e.target.value as PaymentTerm)}>
              {Object.entries(PAYMENT_TERM_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Field>
          {term === "retainer" ? (
            <Field label="Retainer invoiced" htmlFor="retainer_frequency">
              <Select id="retainer_frequency" name="retainer_frequency" defaultValue={initial?.retainer_frequency ?? "monthly"}>
                <option value="monthly">Monthly</option>
                <option value="quarterly">Quarterly</option>
              </Select>
            </Field>
          ) : null}
          <Field label="Valid until" htmlFor="valid_until">
            <Input id="valid_until" name="valid_until" type="date" defaultValue={initial?.valid_until ?? defaultValidUntil} />
          </Field>
        </div>
      </Card>

      <div className="flex justify-end">
        <Button type="submit" disabled={pending || lines.length === 0}>{pending ? "Saving…" : "Save and preview"}</Button>
      </div>
    </form>
  );
}

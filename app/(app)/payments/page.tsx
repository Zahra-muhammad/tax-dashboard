import type { Metadata } from "next";
import Link from "next/link";
import { einvoiceFeeReceivedAction } from "./actions";
import { SavePdf } from "@/components/payments/SavePdf";
import { CountUp } from "@/components/motion/CountUp";
import { Reveal } from "@/components/motion/Reveal";
import { SlidingTabs } from "@/components/motion/SlidingTabs";
import { Button, ButtonLink, Card, CardHeader, EmptyState, PageHeader, Pill, type PillTone } from "@/components/ui/basics";
import { getCurrentUser } from "@/lib/auth/session";
import { loadTaxRules } from "@/lib/data/rules";
import { fmtDate } from "@/lib/format";
import { formatAed } from "@/lib/money";
import { moneyFigures, onMoneyList, type MoneyInvoice } from "@/lib/payments/money";
import { INVOICE_STATUS_LABELS, raiseState } from "@/lib/payments/status";
import { createClient } from "@/lib/supabase/server";
import { dubaiToday } from "@/lib/tax-rules/dates";
import { intValue, ruleInForce } from "@/lib/tax-rules/rules";
import { rowsOf } from "@/lib/data/must";

export const metadata: Metadata = { title: "Payments" };

const TONE: Record<string, PillTone> = { to_raise: "amber", raised: "grey", partly_paid: "amber", received: "green", overdue: "red", no_charge: "grey" };
const FILTERS = [
  ["ready", "Ready to raise"],
  ["waiting", "Waiting for the work"],
  ["outstanding", "Outstanding"],
  ["overdue", "Overdue"],
  ["received", "Received"],
  ["no_charge", "No charge"],
  ["issued_this_month", "Issued this month"],
  ["paid_this_month", "Paid this month"],
  ["all", "All"],
] as const;

type One<T> = T | T[] | null;
const one = <T,>(v: One<T>): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

export default async function PaymentsPage({ searchParams }: PageProps<"/payments">) {
  const sp = await searchParams;
  const user = await getCurrentUser();
  const filter = FILTERS.some(([k]) => k === sp.filter) ? String(sp.filter) : "outstanding";
  // "My work" from the dashboard: only the invoices of clients I own, so the numbers match
  const mine = sp.mine === "1";
  const q = mine ? "&mine=1" : "";
  const supabase = await createClient();
  const today = dubaiToday();
  const month = today.slice(0, 7);
  const [{ data, error }, engagements, rules] = await Promise.all([
    supabase
      .from("invoices")
      .select("id, invoice_no, description, status, trigger_event, raise_from, date_of_supply, total_fils, issued_at, due_at, client:clients(legal_name, owner_id), payments(amount_fils, paid_at, archived_at)")
      .is("archived_at", null)
      .order("created_at", { ascending: false })
      .limit(2000),
    supabase.from("einvoicing_engagements").select("id, provider_name, status, fee_owed_to_finapt_fils, fee_received_on, client:clients(legal_name)").is("archived_at", null),
    loadTaxRules(supabase),
  ]);
  // a failed read must never look like "nothing outstanding"
  if (error) throw error;
  if (engagements.error) throw engagements.error;
  const issueRule = ruleInForce(rules, "vat.tax_invoice.days_after_supply", today);
  const issueDays = issueRule ? intValue(issueRule, "days") : null;

  const rows = (data ?? [])
    .filter((i) => !mine || one(i.client as One<{ owner_id: string | null }>)?.owner_id === user.id)
    .map((i) => {
    const pays = ((i.payments as { amount_fils: number; paid_at: string; archived_at: string | null }[] | null) ?? []).filter((p) => !p.archived_at);
    const paid = pays.reduce((s, p) => s + Number(p.amount_fils), 0);
    const rs = raiseState({ status: String(i.status), raise_from: i.raise_from ? String(i.raise_from) : null, trigger_event: String(i.trigger_event), date_of_supply: i.date_of_supply ? String(i.date_of_supply) : null }, today, issueDays);
    return {
      id: String(i.id),
      no: i.invoice_no ? String(i.invoice_no) : null,
      description: String(i.description),
      client: one(i.client as One<{ legal_name: string }>)?.legal_name ?? "",
      status: String(i.status),
      total: Number(i.total_fils),
      paid,
      issued: i.issued_at ? String(i.issued_at) : null,
      due: i.due_at ? String(i.due_at) : null,
      rs,
      money: { status: String(i.status), total_fils: Number(i.total_fils), issued_at: i.issued_at ? String(i.issued_at) : null, payments: pays.map((p) => ({ amount_fils: Number(p.amount_fils), paid_at: String(p.paid_at) })) } satisfies MoneyInvoice,
    };
  });
  const shown = rows.filter((r) => {
    switch (filter) {
      case "ready": return r.rs.canRaise;
      case "waiting": return r.status === "to_raise" && !r.rs.canRaise;
      case "outstanding": return onMoneyList(r.money, "outstanding", month);
      case "overdue": return r.status === "overdue";
      case "received": return r.status === "received";
      case "no_charge": return r.status === "no_charge";
      case "issued_this_month": return onMoneyList(r.money, "issued_this_month", month);
      case "paid_this_month": return onMoneyList(r.money, "paid_this_month", month);
      default: return true;
    }
  });
  const einvoicingOwed = rowsOf(engagements).reduce((sum, e) => sum + (e.status === "payment_received" ? 0 : Number(e.fee_owed_to_finapt_fils)), 0);
  // the same definitions as the dashboard's Money panel (lib/payments/money.ts)
  const totals = { ...moneyFigures(rows.map((r) => r.money), month), ready: rows.reduce((s, r) => s + (r.rs.canRaise ? r.total : 0), 0) };

  return (
    <>
      <PageHeader
        title="Payments"
        description="Invoices come from accepted proposals and retainers, or you make one yourself. They are chased until paid."
        actions={
          <>
            <a href="/api/payments/export" className="inline-flex h-9 items-center rounded-[10px] border border-line-strong bg-card px-3.5 text-[13px] font-medium hover:bg-hover">Export to Excel</a>
            <ButtonLink href="/payments/new" variant="primary">New invoice</ButtonLink>
          </>
        }
      />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ["Invoiced this month", totals.invoiced, "issued_this_month"],
          ["Received this month", totals.received, "paid_this_month"],
          ["Outstanding", totals.outstanding, "outstanding"],
          ["Ready to raise", totals.ready, "ready"],
        ].map(([label, fils, f]) => (
          <Link key={String(label)} href={`/payments?filter=${String(f)}${q}`} data-testid={`money-${String(f)}`} className="rounded-card border border-line bg-card p-4 hover:border-line-strong">
            <p className="text-[13px] text-muted">{label}</p>
            <p className="mt-1 text-[20px] font-semibold tabular-nums" data-testid="money-value"><CountUp text={formatAed(Number(fils))} /></p>
          </Link>
        ))}
      </div>
      <SlidingTabs label="Show invoices" className="mb-3" items={FILTERS.map(([k, l]) => ({ key: k, href: `/payments?filter=${k}${q}`, current: filter === k, label: l }))} />
      {mine ? (
        <p className="mb-3 text-[13px] text-muted" data-testid="payments-mine">
          Showing the invoices of your clients only. <Link href={`/payments?filter=${filter}`} className="text-azure-strong underline">Show everyone&apos;s</Link>
        </p>
      ) : null}
      <Reveal k={filter}>
      <Card>
        {shown.length === 0 ? (
          <EmptyState title="Nothing here 🎉" icon="✓" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-[13px]">
              <thead className="border-b border-line text-[12px] text-muted"><tr><th className="px-5 py-2 font-medium">Invoice</th><th className="px-3 py-2 font-medium">Client</th><th className="px-3 py-2 font-medium">Status</th><th className="px-3 py-2 font-medium">Due</th><th className="px-3 py-2 text-right font-medium">Paid</th><th className="px-3 py-2 text-right font-medium">Total</th><th className="py-2 pr-5 pl-3 text-right font-medium">PDF</th></tr></thead>
              <tbody data-stagger>
                {shown.map((r) => (
                  <tr key={r.id} className="border-b border-line last:border-0">
                    <td className="px-5 py-2.5"><Link href={`/payments/${r.id}`} className="font-medium hover:underline">{r.no ?? "Not raised"}</Link><span className="block max-w-xs truncate text-[12px] text-muted">{r.description}</span></td>
                    <td className="px-3 py-2.5">{r.client}</td>
                    <td className="px-3 py-2.5">
                      {r.rs.canRaise ? <Pill tone={(r.rs.daysWaiting ?? 0) > 10 ? "red" : "amber"}>Raise invoice{(r.rs.daysWaiting ?? 0) > 0 ? ` (${r.rs.daysWaiting} days)` : ""}</Pill> : <Pill tone={TONE[r.status] ?? "grey"}>{r.status === "to_raise" ? `Waiting for ${r.rs.waitingFor}` : (INVOICE_STATUS_LABELS[r.status] ?? r.status)}</Pill>}
                    </td>
                    <td className="px-3 py-2.5">{fmtDate(r.due)}</td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap tabular-nums">{r.paid ? formatAed(r.paid) : "—"}</td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap tabular-nums">{formatAed(r.total)}</td>
                    <td className="py-2.5 pr-5 pl-3 text-right">{r.status === "no_charge" ? "—" : <SavePdf invoiceId={r.id} no={r.no} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      </Reveal>

      <Card className="mt-5">
        <CardHeader
          title="E-invoicing: fees owed to FinApt"
          subtitle="FinApt doesn't run e-invoicing; these are the fees the third-party providers owe FinApt."
          action={<span className="text-[13px] tabular-nums" data-testid="einvoicing-owed">Still owed: <strong>{formatAed(einvoicingOwed)}</strong></span>}
        />
        {rowsOf(engagements).length === 0 ? (
          <EmptyState title="No e-invoicing engagements" />
        ) : (
          <ul className="divide-y divide-divider">
            {rowsOf(engagements).map((e) => (
              <li key={String(e.id)} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-[13px]" data-testid="einvoicing-row">
                <span>{one(e.client as One<{ legal_name: string }>)?.legal_name} · {String(e.provider_name)}</span>
                <span className="flex items-center gap-2">
                  <span className="tabular-nums">{formatAed(Number(e.fee_owed_to_finapt_fils))}</span>
                  {e.status === "payment_received" ? (
                    <Pill tone="green">Received {fmtDate(e.fee_received_on ? String(e.fee_received_on) : null)}</Pill>
                  ) : (
                    <form action={einvoiceFeeReceivedAction}>
                      <input type="hidden" name="id" value={String(e.id)} />
                      <Button type="submit" variant="secondary" className="h-8">Mark received</Button>
                    </form>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}

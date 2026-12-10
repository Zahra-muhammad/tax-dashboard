import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/ui/basics";
import { Icon } from "@/components/ui/icons";
import { getCurrentUser } from "@/lib/auth/session";
import { CALC_KINDS, type CalcKind } from "@/lib/calculator/kinds";

export const metadata: Metadata = { title: "Calculators" };

const LOOK: Record<CalcKind, { dot: string; badge: string; bring: string[] }> = {
  ct: {
    dot: "bg-tax-ct",
    badge: "bg-tax-ct-soft text-tax-ct-ink",
    bring: ["Trial balance or financial statements", "General ledger (optional)", "Auditor’s report, director’s confirmation (optional)"],
  },
  vat: {
    dot: "bg-tax-vat",
    badge: "bg-blue-bg text-blue-fg",
    bring: ["Sales register for the period", "Purchase register for the period", "Imports list (if any)"],
  },
};

/**
 * The quick calculators (user, 10 Dec 2026: CT and VAT are different things, so they are two
 * calculators). Each is a quick check; "Save to a client" keeps it on one of the client's
 * returns of that kind. Pillar Two (DMTT) is not built while it is under review.
 */
export default async function CalculatorsPage() {
  await getCurrentUser();
  return (
    <>
      <PageHeader title="Calculators" description="A quick check for a client's corporate tax or VAT. To keep one, use “Save to a client” inside the calculator." />
      <div className="grid gap-4 md:grid-cols-2" data-stagger>
        {(["ct", "vat"] as const).map((k) => {
          const info = CALC_KINDS[k];
          const look = LOOK[k];
          return (
            <Link
              key={k}
              href={`/calculator/${k}`}
              data-testid={`calculator-${k}`}
              className="group flex flex-col rounded-[16px] border border-line bg-card p-5 transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:border-line-strong hover:shadow-[0_10px_30px_-18px_rgba(0,0,0,0.35)] motion-reduce:hover:translate-y-0"
            >
              <span className="flex items-center gap-3">
                <span aria-hidden className={`grid size-11 place-items-center rounded-[12px] text-[14px] font-bold ${look.badge}`}>
                  {info.badge}
                </span>
                <span>
                  <span className="flex items-center gap-2 text-[17px] font-semibold">
                    <span aria-hidden className={`size-2 rounded-full ${look.dot}`} />
                    {info.title}
                  </span>
                  <span className="block text-[13px] text-muted">{info.pitch}</span>
                </span>
              </span>
              <span className="mt-4 block text-[12px] font-medium tracking-wide text-muted uppercase">What you need</span>
              <ul className="mt-1.5 space-y-1 text-[13px] text-ink-2">
                {look.bring.map((b) => (
                  <li key={b} className="flex items-center gap-2">
                    <span aria-hidden className="size-1 rounded-full bg-muted" />
                    {b}
                  </li>
                ))}
              </ul>
              <span className="mt-5 inline-flex items-center gap-1.5 text-[13px] font-medium text-azure-strong">
                Open the {k === "ct" ? "corporate tax" : "VAT"} calculator
                <Icon name="arrowRight" size={14} className="transition-transform group-hover:translate-x-0.5" />
              </span>
            </Link>
          );
        })}
      </div>
      <div className="mt-4 rounded-[16px] border border-line bg-soft p-4 opacity-70" aria-disabled="true" data-testid="pillar-two-card">
        <p className="flex items-center gap-2 text-[14px] font-semibold text-ink-2">
          <span aria-hidden className="size-2.5 rounded-full bg-tax-p2" />
          Pillar Two (DMTT) calculator
          <span className="rounded-full bg-line px-2 text-[11px] leading-[18px] font-medium text-muted">On hold</span>
        </p>
        <p className="mt-1 text-[13px] text-muted">Planned. On hold while Pillar Two is under review.</p>
      </div>
    </>
  );
}

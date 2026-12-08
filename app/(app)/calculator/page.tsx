import type { Metadata } from "next";
import { CalculatorApp } from "@/components/calculator/CalculatorApp";
import { getCurrentUser } from "@/lib/auth/session";
import { loadCalculatorRules } from "@/lib/data/calculator";
import { createClient } from "@/lib/supabase/server";
import { dubaiToday } from "@/lib/tax-rules/dates";

export const metadata: Metadata = { title: "Quick calculator" };
export const dynamic = "force-dynamic";

/**
 * A standalone CT & VAT calculator for quick checks. Nothing is saved to a client: to save a
 * calculation, open the calculator from a CT or VAT return task. Pillar Two (DMTT) is not
 * built while it is under review.
 */
export default async function QuickCalculatorPage() {
  const user = await getCurrentUser();
  const supabase = await createClient();
  const rules = await loadCalculatorRules(supabase);

  return (
    <>
      <div className="mb-4 grid gap-3 sm:grid-cols-2">
        <div className="rounded-card border border-line bg-soft p-4">
          <p className="flex items-center gap-2 text-[14px] font-semibold">
            <span aria-hidden className="size-2.5 rounded-full bg-tax-ct" />
            CT &amp; VAT calculator
          </p>
          <p className="mt-1 text-[13px] text-muted">A quick check, not saved to a client. To save a calculation and send it for review, open it from a CT or VAT return task.</p>
        </div>
        <div className="rounded-card border border-line bg-soft p-4 opacity-70" aria-disabled="true" data-testid="pillar-two-card">
          <p className="flex items-center gap-2 text-[14px] font-semibold text-ink-2">
            <span aria-hidden className="size-2.5 rounded-full bg-tax-p2" />
            Pillar Two (DMTT) calculator
            <span className="rounded-full bg-line px-2 text-[11px] leading-[18px] font-medium text-muted">On hold</span>
          </p>
          <p className="mt-1 text-[13px] text-muted">Planned. On hold while Pillar Two is under review.</p>
        </div>
      </div>
      <CalculatorApp mode="standalone" rules={rules} today={dubaiToday()} userId={user.id} />
    </>
  );
}

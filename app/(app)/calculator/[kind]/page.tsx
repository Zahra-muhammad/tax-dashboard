import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CalculatorApp } from "@/components/calculator/CalculatorApp";
import { Icon } from "@/components/ui/icons";
import { getCurrentUser } from "@/lib/auth/session";
import { CALC_KINDS, isCalcKind } from "@/lib/calculator/kinds";
import { loadCalculatorRules } from "@/lib/data/calculator";
import { createClient } from "@/lib/supabase/server";
import { dubaiToday } from "@/lib/tax-rules/dates";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: PageProps<"/calculator/[kind]">): Promise<Metadata> {
  const { kind } = await params;
  return { title: isCalcKind(kind) ? CALC_KINDS[kind].title : "Calculator" };
}

/**
 * A quick corporate tax or VAT check. Nothing is kept until "Save to a client" puts it on
 * one of the client's returns of that kind as a new version, with the files read.
 */
export default async function QuickCalculatorPage({ params }: PageProps<"/calculator/[kind]">) {
  const { kind } = await params;
  if (!isCalcKind(kind)) notFound();
  const user = await getCurrentUser();
  const supabase = await createClient();
  const rules = await loadCalculatorRules(supabase);
  const other = kind === "ct" ? "vat" : "ct";

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-[13px]">
        <Link href="/calculator" className="inline-flex items-center gap-1.5 text-muted hover:text-ink">
          <Icon name="arrowRight" size={14} className="rotate-180" />
          All calculators
        </Link>
        <Link href={`/calculator/${other}`} className="text-azure-strong hover:underline">
          Switch to the {CALC_KINDS[other].name}
        </Link>
      </div>
      <CalculatorApp key={kind} mode="standalone" kind={kind} rules={rules} today={dubaiToday()} userId={user.id} />
    </>
  );
}

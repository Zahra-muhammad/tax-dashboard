import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { InvoiceForm } from "@/components/payments/InvoiceForm";
import { Card, PageHeader } from "@/components/ui/basics";
import { getCurrentUser } from "@/lib/auth/session";
import { loadInvoice } from "@/lib/data/invoices";
import { clientOptions } from "@/lib/data/lookups";
import { loadTaxRules } from "@/lib/data/rules";
import { formatAedAmount } from "@/lib/money";
import { canEditInvoice } from "@/lib/payments/manual";
import { createClient } from "@/lib/supabase/server";
import { dubaiToday } from "@/lib/tax-rules/dates";
import { intValue, ruleInForce } from "@/lib/tax-rules/rules";

export const metadata: Metadata = { title: "Change invoice" };

export default async function EditInvoicePage({ params }: PageProps<"/payments/[id]/edit">) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  await getCurrentUser();
  const supabase = await createClient();
  const [inv, clients, rules] = await Promise.all([loadInvoice(supabase, id), clientOptions(), loadTaxRules(supabase)]);
  if (!inv) notFound();
  if (!canEditInvoice(inv)) redirect(`/payments/${id}`);
  const today = dubaiToday();
  const rule = ruleInForce(rules, "vat.rate.standard", today);
  return (
    <>
      <PageHeader title="Change invoice" description="You can change it until it is raised. After that, mistakes are fixed with a credit note." />
      <Card className="max-w-3xl p-5 sm:p-6">
        <InvoiceForm
          clients={clients}
          vatRateBp={rule ? intValue(rule, "basis_points") : inv.vat_rate_bp}
          today={today}
          values={{
            id,
            clientId: inv.client_id,
            taskId: inv.task_id ?? "",
            description: inv.description,
            amount: formatAedAmount(inv.amount_fils),
            dateOfSupply: inv.date_of_supply ?? today,
            raiseFrom: inv.raise_from ?? today,
          }}
        />
      </Card>
    </>
  );
}

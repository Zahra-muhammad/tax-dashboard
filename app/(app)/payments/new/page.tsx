import type { Metadata } from "next";
import { z } from "zod";
import { InvoiceForm } from "@/components/payments/InvoiceForm";
import { Card, PageHeader } from "@/components/ui/basics";
import { FormMessage } from "@/components/ui/form";
import { getCurrentUser } from "@/lib/auth/session";
import { clientOptions } from "@/lib/data/lookups";
import { loadTaxRules } from "@/lib/data/rules";
import { createClient } from "@/lib/supabase/server";
import { dubaiToday } from "@/lib/tax-rules/dates";
import { intValue, ruleInForce } from "@/lib/tax-rules/rules";

export const metadata: Metadata = { title: "New invoice" };

export default async function NewInvoicePage({ searchParams }: PageProps<"/payments/new">) {
  await getCurrentUser();
  const sp = await searchParams;
  const supabase = await createClient();
  const [clients, rules] = await Promise.all([clientOptions(), loadTaxRules(supabase)]);
  const today = dubaiToday();
  const rule = ruleInForce(rules, "vat.rate.standard", today);
  const client = z.uuid().safeParse(sp.client).data ?? "";
  return (
    <>
      <PageHeader title="New invoice" description="For work that has no proposal. An accepted proposal or a retainer makes its own invoices, so you don't need this page for those." />
      <Card className="max-w-3xl p-5 sm:p-6">
        {rule ? (
          <InvoiceForm
            clients={clients}
            vatRateBp={intValue(rule, "basis_points")}
            today={today}
            values={{ id: null, clientId: clients.some((c) => c.value === client) ? client : "", taskId: "", description: "", amount: "", dateOfSupply: today, raiseFrom: today }}
          />
        ) : (
          <FormMessage tone="error">No VAT rate is in force today, so an invoice can&apos;t be made. Ask the Admin to check the tax rules.</FormMessage>
        )}
      </Card>
    </>
  );
}

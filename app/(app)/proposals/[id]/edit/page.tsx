import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { ProposalBuilder } from "@/components/proposals/ProposalBuilder";
import { PageHeader } from "@/components/ui/basics";
import { getCurrentUser } from "@/lib/auth/session";
import { loadFullProposal } from "@/lib/data/proposals";
import { builderData } from "@/lib/data/proposal-builder";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Edit proposal" };

export default async function EditProposalPage({ params }: PageProps<"/proposals/[id]/edit">) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  await getCurrentUser();
  const supabase = await createClient();
  const [p, data] = await Promise.all([loadFullProposal(supabase, id), builderData()]);
  if (!p) notFound();
  if (!["draft", "pending_approval"].includes(p.status)) redirect(`/proposals/${id}`);
  return (
    <>
      <PageHeader title={`Edit ${p.ref_no}`} description="Saving moves it back to draft. A changed fee needs approval again if it is below the minimum." />
      <ProposalBuilder
        clients={data.clients}
        services={data.services}
        bundles={data.bundles}
        vatRateBp={p.vat_rate_bp}
        minFeeFils={data.minFeeFils}
        defaultValidUntil={data.defaultValidUntil}
        initial={{
          id: p.id,
          client_id: p.client_id,
          payment_term: p.payment_term,
          retainer_frequency: p.retainer_frequency,
          valid_until: p.valid_until ?? data.defaultValidUntil,
          lines: p.lines.map((l) => ({ service_id: l.service_id, quantity: l.quantity, fee_aed: String(l.unit_fee_fils / 100), description: l.description })),
        }}
      />
    </>
  );
}

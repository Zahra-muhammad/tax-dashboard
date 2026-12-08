import type { Metadata } from "next";
import { z } from "zod";
import { ProposalBuilder } from "@/components/proposals/ProposalBuilder";
import { PageHeader } from "@/components/ui/basics";
import { FormMessage } from "@/components/ui/form";
import { getCurrentUser } from "@/lib/auth/session";
import { builderData, presetLines } from "@/lib/data/proposal-builder";

export const metadata: Metadata = { title: "New proposal" };

export default async function NewProposalPage({ searchParams }: PageProps<"/proposals/new">) {
  const sp = await searchParams;
  await getCurrentUser();
  const data = await builderData();
  const defaultClient = typeof sp.client === "string" && z.uuid().safeParse(sp.client).success ? sp.client : undefined;
  // from "Add client" → "Send a proposal first": the services ticked there
  const serviceIds = typeof sp.services === "string" ? sp.services.split(",").filter((id) => z.uuid().safeParse(id).success) : [];
  const preset = await presetLines(defaultClient, serviceIds, data.services);
  return (
    <>
      <PageHeader title="New proposal" description="Pick the client, services, fees and payment term. The rest (scope, documents, VAT, totals, reference number) fills itself in." />
      {sp.from === "new_client" ? (
        <div className="mb-4">
          <FormMessage tone="success">Client added. The services you ticked are below: add the fees and the payment term, then save and preview.</FormMessage>
        </div>
      ) : null}
      {typeof sp.upload_failed === "string" ? (
        <div className="mb-4">
          <FormMessage tone="error">Some files didn&apos;t upload: {sp.upload_failed}. Add them on the client&apos;s Documents tab.</FormMessage>
        </div>
      ) : null}
      {data.vatMissing ? <div className="mb-4"><FormMessage tone="error">No VAT rate is in force today. Ask the Admin to check Settings → Tax rules.</FormMessage></div> : null}
      <ProposalBuilder
        clients={data.clients}
        services={data.services}
        bundles={data.bundles}
        vatRateBp={data.vatRateBp}
        minFeeFils={data.minFeeFils}
        defaultValidUntil={data.defaultValidUntil}
        defaultClient={defaultClient}
        preset={preset}
      />
    </>
  );
}

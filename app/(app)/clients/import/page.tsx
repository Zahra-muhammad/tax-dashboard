import type { Metadata } from "next";
import { ImportWizard } from "@/components/clients/ImportWizard";
import { PageHeader } from "@/components/ui/basics";
import { getCurrentUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Import clients" };

export default async function ImportClientsPage() {
  await getCurrentUser();
  return (
    <>
      <PageHeader title="Import clients from Excel" description="Preview the rows, match the columns, catch duplicates by TRN or licence number, then import." />
      <ImportWizard />
    </>
  );
}

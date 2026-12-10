import type { Metadata } from "next";
import { ClientForm } from "@/components/clients/ClientForm";
import { Card, PageHeader } from "@/components/ui/basics";
import { getCurrentUser } from "@/lib/auth/session";
import { loadPlanContext } from "@/lib/data/client-plan";
import { clientOptions, staffOptions } from "@/lib/data/lookups";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Add client" };

export default async function NewClientPage() {
  const user = await getCurrentUser();
  const supabase = await createClient();
  const [owners, clients, planContext] = await Promise.all([staffOptions(), clientOptions(), loadPlanContext(supabase)]);
  return (
    <>
      <PageHeader
        title="Add client"
        description="Type it once: the proposal, tasks, emails and invoices all reuse these details. Go through the sections one by one; on the last one, tick the client's services to set up their plan of work."
      />
      <Card className="p-5 sm:p-6">
        <ClientForm owners={owners} clients={clients} canChangeOwner={user.role !== "staff"} planContext={planContext} />
      </Card>
    </>
  );
}

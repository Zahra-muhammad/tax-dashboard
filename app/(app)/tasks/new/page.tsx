import type { Metadata } from "next";
import { NewTaskForm } from "@/components/tasks/NewTaskForm";
import { Card, PageHeader } from "@/components/ui/basics";
import { getCurrentUser } from "@/lib/auth/session";
import { clientOptions, serviceOptions, staffOptions } from "@/lib/data/lookups";

export const metadata: Metadata = { title: "New task" };

export default async function NewTaskPage({ searchParams }: PageProps<"/tasks/new">) {
  const sp = await searchParams;
  const user = await getCurrentUser();
  const [clients, services, staff] = await Promise.all([clientOptions(), serviceOptions(), staffOptions()]);
  return (
    <>
      <PageHeader title="New task" description="Pick the client and the service: the checklist is copied in, the legal deadline is worked out from the rules, and the expected end comes from the tracker." />
      <Card className="p-5 sm:p-6">
        <NewTaskForm
          clients={clients}
          services={services}
          staff={staff}
          canAssign={user.role !== "staff"}
          defaultClient={typeof sp.client === "string" ? sp.client : undefined}
          defaultTax={typeof sp.tax === "string" ? sp.tax : undefined}
        />
      </Card>
    </>
  );
}

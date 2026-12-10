import type { Metadata } from "next";
import { NewTaskForm } from "@/components/tasks/NewTaskForm";
import { Card, PageHeader } from "@/components/ui/basics";
import { getCurrentUser } from "@/lib/auth/session";
import { servicesForClient } from "@/lib/clients/services";
import { clientOptions, clientServiceIds, serviceOptions, staffOptions } from "@/lib/data/lookups";

export const metadata: Metadata = { title: "New task" };

export default async function NewTaskPage({ searchParams }: PageProps<"/tasks/new">) {
  const sp = await searchParams;
  const user = await getCurrentUser();
  const [clients, services, staff] = await Promise.all([clientOptions(), serviceOptions(), staffOptions()]);
  // opened from a client's page: that client, and only the services they have been under
  const client = sp.from === "client" ? clients.find((c) => c.value === sp.client) : undefined;
  const { list, own } = client ? servicesForClient(services, await clientServiceIds(client.value)) : { list: services, own: false };
  return (
    <>
      <PageHeader title="New task" description="Pick the client and the service: the checklist is copied in, the legal deadline is worked out from the rules, and the expected end comes from the tracker." />
      <Card className="p-5 sm:p-6">
        <NewTaskForm
          clients={clients}
          services={list}
          fixedClient={client ? { ...client, ownServices: own } : undefined}
          staff={staff}
          canAssign={user.role !== "staff"}
          defaultClient={typeof sp.client === "string" ? sp.client : undefined}
          defaultTax={typeof sp.tax === "string" ? sp.tax : undefined}
        />
      </Card>
    </>
  );
}

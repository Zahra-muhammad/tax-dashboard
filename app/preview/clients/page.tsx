import type { Metadata } from "next";
import { BulkClientActions } from "@/components/clients/BulkClientActions";
import { ClientListView } from "@/components/clients/ClientListView";
import type { ClientListFilters } from "@/lib/clients/list";
import { previewRead } from "@/lib/preview/db";
import { previewClientRows, previewStaffOptions } from "@/lib/preview/queries";

export const metadata: Metadata = { title: "Clients" };

function str(v: string | string[] | undefined): string {
  return typeof v === "string" ? v : "";
}

/** Preview of app/(app)/clients with the 40 fake demo clients. */
export default async function PreviewClientsPage({ searchParams }: PageProps<"/preview/clients">) {
  const sp = await searchParams;
  const filters: ClientListFilters = { q: str(sp.q).trim(), status: str(sp.status), treatment: str(sp.treatment), owner: str(sp.owner), service: str(sp.service) };
  const { rows, owners, today } = await previewRead(async (tx, _v, today) => ({
    rows: await previewClientRows(tx, filters),
    owners: await previewStaffOptions(tx),
    today,
  }));
  return <ClientListView rows={rows} filters={filters} owners={owners} today={today} bulkActions={<BulkClientActions readOnly />} />;
}

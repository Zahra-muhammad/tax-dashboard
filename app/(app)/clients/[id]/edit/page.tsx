import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ClientForm, type ClientFormValues } from "@/components/clients/ClientForm";
import { Card, PageHeader } from "@/components/ui/basics";
import { getCurrentUser } from "@/lib/auth/session";
import { clientOptions, staffOptions } from "@/lib/data/lookups";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Edit client" };

export default async function EditClientPage({ params }: PageProps<"/clients/[id]/edit">) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const user = await getCurrentUser();
  const supabase = await createClient();
  const [{ data, error: readError }, owners, clients] = await Promise.all([
    supabase.from("clients").select("*").eq("id", id).is("archived_at", null).maybeSingle(),
    staffOptions(),
    clientOptions(),
  ]);
  if (readError) throw readError; // never show "nothing" because a read failed
  if (!data) notFound();
  const initial = data as ClientFormValues;
  return (
    <>
      <PageHeader title={`Edit ${initial.legal_name ?? "client"}`} />
      <Card className="p-5 sm:p-6">
        <ClientForm initial={initial} owners={owners} clients={clients} canChangeOwner={user.role !== "staff"} />
      </Card>
    </>
  );
}

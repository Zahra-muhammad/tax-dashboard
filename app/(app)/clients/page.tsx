import type { Metadata } from "next";
import { z } from "zod";
import { BulkClientActions } from "@/components/clients/BulkClientActions";
import { ClientListView } from "@/components/clients/ClientListView";
import { getCurrentUser } from "@/lib/auth/session";
import { clientListRowSchema } from "@/lib/clients/list";
import { CLIENT_STATUSES, TAX_TREATMENTS } from "@/lib/clients/schema";
import { staffOptions } from "@/lib/data/lookups";
import { createClient } from "@/lib/supabase/server";
import { dubaiToday } from "@/lib/tax-rules/dates";
import { rowsOf } from "@/lib/data/must";

export const metadata: Metadata = { title: "Clients" };

function str(v: string | string[] | undefined): string {
  return typeof v === "string" ? v : "";
}

export default async function ClientsPage({ searchParams }: PageProps<"/clients">) {
  const params = await searchParams;
  const user = await getCurrentUser();
  const q = str(params.q).trim();
  const status = str(params.status);
  const treatment = str(params.treatment);
  const owner = str(params.owner);
  const service = str(params.service);

  const supabase = await createClient();
  let query = supabase
    .from("clients")
    .select(
      "id, legal_name, status, tax_treatment, ct_trn, vat_trn, trade_license_no, trade_license_expiry, emirates_id_masked, emirates_id_expiry, passport_expiry, owner:profiles!clients_owner_id_fkey(full_name)",
    )
    .is("archived_at", null)
    .order("legal_name")
    .limit(500);
  if (q) {
    const like = `%${q.replace(/[%_,()]/g, " ")}%`;
    query = query.or(`legal_name.ilike.${like},trade_name.ilike.${like},ct_trn.ilike.${like},vat_trn.ilike.${like},trade_license_no.ilike.${like}`);
  }
  if ((CLIENT_STATUSES as readonly string[]).includes(status)) query = query.eq("status", status);
  if ((TAX_TREATMENTS as readonly string[]).includes(treatment)) query = query.eq("tax_treatment", treatment);
  if (z.uuid().safeParse(owner).success) query = query.eq("owner_id", owner);
  if (service) {
    // clients with work (tasks or repeats) for this tax
    const ids = rowsOf(await supabase.from("services").select("id").eq("tax", service)).map((s) => String(s.id));
    const [t, r] = await Promise.all([
      supabase.from("tasks").select("client_id").in("service_id", ids).is("archived_at", null),
      supabase.from("recurrences").select("client_id").in("service_id", ids).eq("active", true),
    ]);
    const clientIds = [...new Set([...rowsOf(t), ...rowsOf(r)].map((x) => String(x.client_id)))];
    query = query.in("id", clientIds.length ? clientIds : ["00000000-0000-0000-0000-000000000000"]);
  }

  const [{ data, error }, owners] = await Promise.all([query, staffOptions()]);
  if (error) throw error;
  const rows = z.array(clientListRowSchema).parse(data ?? []);

  return (
    <ClientListView
      rows={rows}
      filters={{ q, status, treatment, owner, service }}
      owners={owners}
      today={dubaiToday()}
      bulkActions={<BulkClientActions canDelete={user.role === "admin"} />}
      archivedNotice={params.archived === "1"}
      deletedNotice={params.deleted === "1" ? Math.max(1, Number(str(params.n)) || 1) : null}
    />
  );
}

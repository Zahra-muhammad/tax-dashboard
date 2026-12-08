import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { xlsxResponse } from "@/lib/http";
import { dataRequestSheets } from "@/lib/clients/data-request";
import { writeWorkbook } from "@/lib/import/excel";
import { logError } from "@/lib/log-error";
import { createClient } from "@/lib/supabase/server";

/**
 * Everything FinApt holds about one client, for a data request under the UAE
 * Personal Data Protection Law. Admin only. Includes the full identity
 * numbers, so the view is logged in the audit log.
 */
export async function GET(_request: NextRequest, { params }: RouteContext<"/api/clients/[id]/export">) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return new NextResponse("Not found", { status: 404 });
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (!userId) return new NextResponse("Please log in", { status: 401 });
  const { data: me } = await supabase.from("profiles").select("role").eq("id", userId).single();
  if (me?.role !== "admin") return new NextResponse("Only the Admin can export a client's data.", { status: 403 });

  const one = (table: string) => supabase.from(table).select("*").eq("client_id", id);
  const [client, identity, contacts, documents, comms, tasks, proposals, invoices] = await Promise.all([
    supabase.from("clients").select("*").eq("id", id),
    supabase.rpc("reveal_client_identity", { p_client_id: id }), // logged as view_pii
    one("client_contacts"),
    one("client_documents"),
    one("communications"),
    one("tasks"),
    one("proposals"),
    one("invoices"),
  ]);
  if (client.error) throw client.error;
  if (!client.data?.length) return new NextResponse("Not found", { status: 404 });
  const invoiceIds = (invoices.data ?? []).map((i) => String((i as { id: string }).id));
  const payments = invoiceIds.length ? await supabase.from("payments").select("*").in("invoice_id", invoiceIds) : { data: [], error: null };

  // a data request is never answered with a file that silently leaves something out
  const built = dataRequestSheets({
    Client: client,
    Identity: { data: identity.data as unknown[] | null, error: identity.error },
    Contacts: contacts,
    Documents: documents,
    Communication: comms,
    Tasks: tasks,
    Proposals: proposals,
    Invoices: invoices,
    Payments: payments,
  });
  if ("failed" in built) {
    logError(new Error("client data export: some records couldn't be read"), { where: "client data export", failed: built.failed.join(", ") });
    return new NextResponse("The export couldn't be made completely (" + built.failed.join(", ") + "). Nothing was downloaded. Please try again.", { status: 500 });
  }
  const bytes = writeWorkbook(built.sheets);
  return xlsxResponse(bytes, `client-data-${id.slice(0, 8)}`);
}

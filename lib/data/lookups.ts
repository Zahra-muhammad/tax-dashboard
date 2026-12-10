import "server-only";
import { rowsOf } from "@/lib/data/must";
import { createClient } from "@/lib/supabase/server";

export interface Option {
  value: string;
  label: string;
}

/** Active staff, for owner / assignee / reviewer pickers. */
export async function staffOptions(): Promise<(Option & { role: string })[]> {
  const supabase = await createClient();
  const { data, error: readError } = await supabase.from("profiles").select("id, full_name, role").eq("active", true).is("archived_at", null).order("full_name");
  if (readError) throw readError; // never show "nothing" because a read failed
  return (data ?? []).map((p) => ({ value: String(p.id), label: String(p.full_name), role: String(p.role) }));
}

/** Clients, for pickers. */
export async function clientOptions(): Promise<Option[]> {
  const supabase = await createClient();
  const { data, error: readError } = await supabase.from("clients").select("id, legal_name").is("archived_at", null).order("legal_name").limit(2000);
  if (readError) throw readError; // never show "nothing" because a read failed
  return (data ?? []).map((c) => ({ value: String(c.id), label: String(c.legal_name) }));
}

/** The services a client has been under: any work (finished work too) or a repeat, as on the client's Services tab. */
export async function clientServiceIds(clientId: string): Promise<string[]> {
  const supabase = await createClient();
  const [tasks, repeats] = await Promise.all([
    supabase.from("tasks").select("service_id").eq("client_id", clientId).is("archived_at", null),
    supabase.from("recurrences").select("service_id").eq("client_id", clientId).is("archived_at", null),
  ]);
  return [...new Set([...rowsOf(tasks), ...rowsOf(repeats)].map((r) => String(r.service_id)))];
}

/** Types of work (the trackers): "Registration" is the CT and the VAT registrations together. The value works as a "service" filter. */
export async function workTypeOptions(): Promise<Option[]> {
  const supabase = await createClient();
  const { data, error: readError } = await supabase.from("tracker_types").select("code, name").is("archived_at", null).order("name");
  if (readError) throw readError; // never show "nothing" because a read failed
  return (data ?? []).map((t) => ({ value: `type:${String(t.code)}`, label: `All ${String(t.name)} work` }));
}

/** Enabled services (optionally for one tax), for pickers. */
export async function serviceOptions(tax?: string): Promise<(Option & { tax: string; code: string })[]> {
  const supabase = await createClient();
  let q = supabase.from("services").select("id, code, short_name, tax").eq("enabled", true).is("archived_at", null).order("sort_order");
  if (tax) q = q.eq("tax", tax);
  const { data, error: readError } = await q;
  if (readError) throw readError; // never show "nothing" because a read failed
  return (data ?? []).map((s) => ({ value: String(s.id), label: `${String(s.code)} ${String(s.short_name)}`, tax: String(s.tax), code: String(s.code) }));
}

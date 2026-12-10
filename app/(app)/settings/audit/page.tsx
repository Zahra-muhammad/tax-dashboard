import type { Metadata } from "next";
import { z } from "zod";
import { HistoryList } from "@/components/history/HistoryList";
import { Card, CardHeader, NoAccess } from "@/components/ui/basics";
import { userFor } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { rowsOf } from "@/lib/data/must";

export const metadata: Metadata = { title: "Audit log" };

const rowSchema = z.object({
  id: z.uuid(),
  at: z.string(),
  action: z.string(),
  entity: z.string(),
  user_id: z.uuid().nullable(),
  before: z.record(z.string(), z.unknown()).nullable(),
  after: z.record(z.string(), z.unknown()).nullable(),
  via: z.string().nullable(),
});

export default async function AuditPage() {
  const { allowed } = await userFor("settings-admin");
  if (!allowed) return <NoAccess area="The audit log" who="the Admin" />;

  const supabase = await createClient();
  const [logRes, peopleRes] = await Promise.all([
    supabase.from("audit_log").select("id, at, action, entity, user_id, before, after, via").order("at", { ascending: false }).limit(100),
    supabase.from("profiles").select("id, full_name"),
  ]);
  if (logRes.error) throw logRes.error;
  const names = new Map(rowsOf(peopleRes).map((p) => [String(p.id), String(p.full_name)]));
  const rows = z
    .array(rowSchema)
    .parse(rowsOf(logRes))
    .map((r) => ({ ...r, user_name: r.user_id ? (names.get(r.user_id) ?? "Former staff member") : null }));

  return (
    <Card>
      <CardHeader title="Latest 100 changes" subtitle="Every create, update, stage change, reassignment, approval and ID-number view. Nobody can edit or delete this log." />
      <HistoryList rows={rows} showEntity names={names} />
    </Card>
  );
}

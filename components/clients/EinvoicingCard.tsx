import { z } from "zod";
import { Card, CardHeader, Pill, UnconfirmedTag } from "@/components/ui/basics";
import { loadTaxRules } from "@/lib/data/rules";
import { fmtDate } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { dubaiToday } from "@/lib/tax-rules/dates";
import { EINVOICING_GROUP_LABELS, einvoicingDates, type EinvoicingGroup } from "@/lib/tax-rules/einvoicing";

const rowSchema = z.object({ id: z.string(), provider_name: z.string(), status: z.string(), revenue_group: z.enum(["large", "small", "government"]).nullable() });

/** The client's e-invoicing dates, so the team can warn them. Only shown for e-invoicing clients. */
export async function EinvoicingCard({ clientId }: { clientId: string }) {
  const supabase = await createClient();
  const [{ data }, rules] = await Promise.all([
    supabase.from("einvoicing_engagements").select("id, provider_name, status, revenue_group").eq("client_id", clientId).is("archived_at", null),
    loadTaxRules(supabase),
  ]);
  const rows = z.array(rowSchema).parse(data ?? []);
  if (rows.length === 0) return null;
  const today = dubaiToday();
  return (
    <Card>
      <CardHeader title="E-invoicing" subtitle="FinApt doesn’t run e-invoicing; these are the client’s own dates, to warn them in time." />
      <ul className="divide-y divide-divider">
        {rows.map((e) => {
          const d = einvoicingDates(e.revenue_group as EinvoicingGroup | null, rules, today);
          return (
            <li key={e.id} className="space-y-1.5 px-5 py-3 text-[13px]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">{e.provider_name}</span>
                <Pill>{e.status.replace(/_/g, " ")}</Pill>
              </div>
              {d.kind === "dates" ? (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-muted">
                  <span>{EINVOICING_GROUP_LABELS[d.group]}</span>
                  <span>Appoint a provider by <strong className={d.appointAspBy < today ? "text-red-fg" : "text-ink"}>{fmtDate(d.appointAspBy)}</strong></span>
                  <span>Go-live <strong className="text-ink">{fmtDate(d.goLive)}</strong></span>
                  {!d.confirmedByTaxTeam ? <UnconfirmedTag /> : null}
                </div>
              ) : (
                <p className="text-muted">{d.reason}</p>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

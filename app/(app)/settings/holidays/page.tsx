import type { Metadata } from "next";
import { archiveHolidayAction } from "../catalog-actions";
import { HolidaysForm } from "@/components/settings/CatalogForms";
import { Button, Card, CardHeader, EmptyState, NoAccess, Pill } from "@/components/ui/basics";
import { userFor } from "@/lib/auth/session";
import { fmtDate } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { dubaiToday } from "@/lib/tax-rules/dates";

export const metadata: Metadata = { title: "Public holidays" };

export default async function HolidaysPage() {
  const { allowed } = await userFor("settings-admin");
  if (!allowed) return <NoAccess area="Public holidays" who="the Admin" />;
  const supabase = await createClient();
  const { data, error: readError } = await supabase.from("public_holidays").select("id, date, name").is("archived_at", null).order("date");
  if (readError) throw readError; // never show "nothing" because a read failed
  const nextYear = Number(dubaiToday().slice(0, 4)) + 1;
  const years = [...new Set((data ?? []).map((h) => String(h.date).slice(0, 4)))];
  const hasNext = years.includes(String(nextYear));

  return (
    <div className="space-y-5">
      <Card className="px-5 py-4 text-[13px] text-muted">
        Business days are Monday to Friday, minus these holidays. Islamic holidays move with the moon sighting, so load the official list each year.{" "}
        {hasNext ? <Pill tone="green">{nextYear} entered</Pill> : <Pill tone="amber">{nextYear} not entered yet</Pill>}
      </Card>
      <Card>
        <CardHeader title="Add holidays" />
        <div className="p-5"><HolidaysForm /></div>
      </Card>
      {years.length === 0 ? (
        <Card><EmptyState title="No holidays loaded">Until they are, business-day deadlines only skip weekends.</EmptyState></Card>
      ) : (
        years.map((y) => (
          <Card key={y}>
            <CardHeader title={y} />
            <ul className="divide-y divide-divider">
              {(data ?? [])
                .filter((h) => String(h.date).startsWith(y))
                .map((h) => (
                  <li key={String(h.id)} className="flex items-center justify-between px-5 py-2.5 text-[13px]">
                    <span><span className="tabular-nums">{fmtDate(String(h.date))}</span> · {String(h.name)}</span>
                    <form action={archiveHolidayAction}>
                      <input type="hidden" name="id" value={String(h.id)} />
                      <Button type="submit" variant="ghost" className="h-7 text-muted">Remove</Button>
                    </form>
                  </li>
                ))}
            </ul>
          </Card>
        ))
      )}
    </div>
  );
}

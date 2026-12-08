import type { Metadata } from "next";
import { z } from "zod";
import { archiveBundleAction } from "../bundle-actions";
import { BundleForm } from "@/components/settings/BundleForm";
import { Button, Card, CardHeader, EmptyState, NoAccess } from "@/components/ui/basics";
import { userFor } from "@/lib/auth/session";
import { serviceOptions } from "@/lib/data/lookups";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Bundles" };

const itemsSchema = z.array(z.object({ quantity: z.number(), archived_at: z.string().nullable(), service: z.object({ code: z.string(), short_name: z.string() }).nullable() }));

export default async function BundlesPage() {
  const { allowed } = await userFor("settings-admin");
  if (!allowed) return <NoAccess area="Bundles" who="the Admin" />;
  const supabase = await createClient();
  const [{ data, error: readError }, services] = await Promise.all([
    supabase.from("bundles").select("id, name, description, items:bundle_items(quantity, archived_at, service:services(code, short_name))").is("archived_at", null).order("name"),
    serviceOptions(),
  ]);
  if (readError) throw readError; // never show "nothing" because a read failed
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Bundles" subtitle="Common packages staff can add to a proposal in one click." />
        {(data ?? []).length === 0 ? (
          <EmptyState title="No bundles yet" />
        ) : (
          <ul className="divide-y divide-divider">
            {(data ?? []).map((b) => (
              <li key={String(b.id)} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-[13px]">
                <span>
                  <span className="font-medium">{String(b.name)}</span>
                  <span className="block text-muted">
                    {itemsSchema
                      .parse(b.items ?? [])
                      .filter((i) => !i.archived_at)
                      .map((i) => `${i.service?.short_name ?? ""}${i.quantity > 1 ? ` × ${i.quantity}` : ""}`)
                      .join(" + ")}
                  </span>
                </span>
                <form action={archiveBundleAction}>
                  <input type="hidden" name="id" value={String(b.id)} />
                  <Button type="submit" variant="ghost" className="h-8 text-muted">Remove</Button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card>
        <CardHeader title="Add a bundle" />
        <div className="p-5"><BundleForm services={services} /></div>
      </Card>
    </div>
  );
}

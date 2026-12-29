import type { Metadata } from "next";
import { z } from "zod";
import { Card, CardHeader, EmptyState, NoAccess, Pill } from "@/components/ui/basics";
import { userFor } from "@/lib/auth/session";
import { rowsOf } from "@/lib/data/must";
import { fmtDateTime } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Notification emails (demo)" };

const row = z.object({
  id: z.uuid(),
  to_address: z.string(),
  subject: z.string(),
  body_text: z.string(),
  created_at: z.string(),
});

const SHOWN = 100;

/**
 * The demo email sender's outbox: the notification emails people asked for ("Also email me my
 * notifications"), saved and never sent. Admin only (the database's row rules say the same).
 */
export default async function DemoEmailsPage() {
  const { allowed } = await userFor("settings-admin");
  if (!allowed) return <NoAccess area="Notification emails (demo)" who="the Admin" />;
  const supabase = await createClient();
  const emails = z.array(row).parse(
    rowsOf(await supabase.from("demo_email_outbox").select("id, to_address, subject, body_text, created_at").order("created_at", { ascending: false }).limit(SHOWN)),
  );

  return (
    <Card>
      <CardHeader
        title="Notification emails (demo)"
        subtitle="What staff who switched on “Also email me my notifications” would receive. These are saved here only: nothing is sent. Real sending comes later through Microsoft 365."
        action={<Pill tone="amber">Not sent</Pill>}
      />
      {emails.length === 0 ? (
        <EmptyState title="No emails yet">They appear here when someone with the email switch on gets a notification.</EmptyState>
      ) : (
        <ol className="divide-y divide-divider" data-testid="demo-emails">
          {emails.map((e) => (
            <li key={e.id} className="px-5 py-3">
              <details>
                <summary className="flex cursor-pointer flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <span className="min-w-0 text-[13.5px] font-medium break-words">{e.subject}</span>
                  <span className="text-[12.5px] text-muted">
                    To {e.to_address} · {fmtDateTime(e.created_at)}
                  </span>
                </summary>
                <pre className="mt-2 rounded-[10px] bg-soft p-3 font-sans text-[12.5px] leading-relaxed whitespace-pre-wrap text-ink-2">{e.body_text}</pre>
              </details>
            </li>
          ))}
        </ol>
      )}
      {emails.length === SHOWN ? <p className="border-t border-divider px-5 py-3 text-[12.5px] text-muted">The newest {SHOWN} are shown.</p> : null}
    </Card>
  );
}

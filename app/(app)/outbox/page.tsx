import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { Card, EmptyState, NoAccess, PageHeader, Pill, type PillTone } from "@/components/ui/basics";
import { userFor } from "@/lib/auth/session";
import { emailLive } from "@/lib/env";
import { fmtDateTime } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Outbox" };

const rowSchema = z.object({
  id: z.uuid(),
  to_addresses: z.array(z.string()),
  subject: z.string(),
  html: z.string(),
  status: z.string(),
  created_at: z.string(),
  sent_at: z.string().nullable(),
  client_id: z.string().nullable(),
  client: z.object({ legal_name: z.string() }).nullable(),
});

const STATUS: Record<string, { label: string; tone: PillTone }> = {
  held: { label: "Held (not sent)", tone: "grey" },
  queued: { label: "Waiting to send", tone: "amber" },
  sent: { label: "Sent", tone: "green" },
  failed: { label: "Failed", tone: "red" },
};

/**
 * Every email the app would send (section 1: email safety). While EMAIL_LIVE is off nothing
 * leaves: each email is "held" here, shown exactly as the client would see it.
 */
export default async function OutboxPage() {
  const { allowed } = await userFor("outbox");
  if (!allowed) return <NoAccess area="The Outbox" who="the Admin" />;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("email_outbox")
    .select("id, to_addresses, subject, html, status, created_at, sent_at, client_id, client:clients(legal_name)")
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) throw error;
  const rows = z.array(rowSchema).parse(data ?? []);
  const live = emailLive();

  return (
    <>
      <PageHeader
        title="Outbox"
        description={
          live
            ? "Real emails are switched ON (EMAIL_LIVE=true)."
            : "Real emails are switched OFF. Every email the app would send is held here instead, so you can see exactly what would have gone out. Nothing is sent."
        }
      />
      <Card>
        {rows.length === 0 ? (
          <EmptyState title="Nothing in the outbox" icon="✉">
            Emails to clients (document requests, reminders, invoices) will appear here.
          </EmptyState>
        ) : (
          <ul className="divide-y divide-divider">
            {rows.map((r) => {
              const status = STATUS[r.status] ?? { label: r.status, tone: "grey" as const };
              return (
                <li key={r.id} data-testid="outbox-email">
                  <details className="group px-5 py-3">
                    <summary className="flex cursor-pointer flex-wrap items-center gap-2">
                      <Pill tone={status.tone}>{status.label}</Pill>
                      <span className="font-medium">{r.subject}</span>
                      <span className="text-[13px] text-muted">to {r.to_addresses.join(", ")}</span>
                      <span className="ml-auto text-[12px] text-muted">{fmtDateTime(r.created_at)}</span>
                    </summary>
                    <div className="mt-3 space-y-2">
                      {r.client && r.client_id ? (
                        <p className="text-[13px]">
                          Client: <Link className="text-azure-strong underline" href={`/clients/${r.client_id}`}>{r.client.legal_name}</Link>
                        </p>
                      ) : null}
                      {/* the email as the client would see it: a sandboxed frame runs no scripts and can't reach the app */}
                      <iframe title={`Email: ${r.subject}`} sandbox="" srcDoc={r.html} className="h-[420px] w-full rounded-[10px] border border-line bg-white" />
                      <details>
                        <summary className="cursor-pointer text-[12px] text-muted hover:text-ink">Show the HTML</summary>
                        {/* plain text: stored HTML is never injected into the page */}
                        <pre className="mt-2 overflow-x-auto rounded-[10px] bg-canvas p-3 text-[12px] whitespace-pre-wrap text-muted">{r.html}</pre>
                      </details>
                    </div>
                  </details>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}

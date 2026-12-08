import type { Metadata } from "next";
import { TemplateForm } from "@/components/settings/TemplateForm";
import { Card, NoAccess } from "@/components/ui/basics";
import { userFor } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Email templates" };

export default async function TemplatesPage() {
  const { allowed } = await userFor("settings-admin");
  if (!allowed) return <NoAccess area="Email templates" who="the Admin" />;
  const supabase = await createClient();
  const { data, error: readError } = await supabase.from("email_templates").select("id, key, name, subject, body_html, placeholders").is("archived_at", null).order("name");
  if (readError) throw readError; // never show "nothing" because a read failed
  return (
    <div className="space-y-3">
      <p className="text-[13px] text-muted">
        Clients never log in: these emails are how they hear from us. Use placeholders like {"{{client_name}}"}. Values are filled in safely when the email is made.
      </p>
      {(data ?? []).map((t) => (
        <Card key={String(t.id)}>
          <details>
            <summary className="cursor-pointer px-5 py-4">
              <span className="font-medium">{String(t.name)}</span>
              <span className="ml-2 text-[13px] text-muted">{String(t.subject)}</span>
            </summary>
            <div className="border-t border-line p-5">
              <TemplateForm t={{ id: String(t.id), subject: String(t.subject), body_html: String(t.body_html), placeholders: (t.placeholders as string[]) ?? [] }} />
            </div>
          </details>
        </Card>
      ))}
    </div>
  );
}

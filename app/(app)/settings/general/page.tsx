import type { Metadata } from "next";
import { z } from "zod";
import { SettingForm } from "@/components/settings/forms";
import { Card, CardHeader, NoAccess } from "@/components/ui/basics";
import { userFor } from "@/lib/auth/session";
import { SETTING_KINDS, settingInputValue } from "@/lib/settings-schema";
import { usesOutsideAi } from "@/lib/data/assistant";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Settings" };

const rowSchema = z.object({
  key: z.string(),
  value: z.unknown(),
  label: z.string(),
  description: z.string().nullable(),
  category: z.string(),
});

const CATEGORY_LABELS: Record<string, string> = {
  company: "Company details (proposals and invoices)",
  deadlines: "Deadlines and working days",
  reminders: "Reminders",
  dashboard: "Dashboard",
  proposals: "Proposals",
  payments: "Payments",
  email: "Email",
  security: "Security",
  assistant: "Assistant",
};

/** The saved text can't know whether FinApt switched Claude on (ASSISTANT_API_KEY), so this says it as it is. */
const assistantText = () =>
  `The round face at the bottom right of every page, with a chat for each person. Off = nobody sees it. ${usesOutsideAi() ? "Claude, an outside AI service, answers: the chat and what it looks up (client names, tasks, deadlines, checklists, colleagues’ names) are sent there. Never files, contact details, TRNs, ID numbers or money." : "No outside AI service is used."}`;

export default async function GeneralSettingsPage() {
  const { allowed } = await userFor("settings-admin");
  if (!allowed) return <NoAccess area="General settings" who="the Admin" />;

  const supabase = await createClient();
  const { data, error } = await supabase.from("settings").select("key, value, label, description, category").is("archived_at", null).order("key");
  if (error) throw error;
  const rows = z.array(rowSchema).parse(data ?? []).filter((r) => SETTING_KINDS[r.key]);
  const categories = Object.keys(CATEGORY_LABELS).filter((c) => rows.some((r) => r.category === c));

  return (
    <div className="space-y-6">
      {categories.map((category) => (
        <Card key={category}>
          <CardHeader title={CATEGORY_LABELS[category] ?? category} />
          <ul className="divide-y divide-divider">
            {rows
              .filter((r) => r.category === category)
              .map((r) => (
                <li key={r.key} className="grid gap-2 px-5 py-4 md:grid-cols-[1fr_auto] md:items-start">
                  <div>
                    <p className="font-medium">{r.label}</p>
                    {r.description ? <p className="text-[13px] text-muted">{r.key === "assistant_enabled" ? assistantText() : r.description}</p> : null}
                    {r.value === null ? <p className="mt-1 text-[12px] text-amber-fg">Not set yet</p> : null}
                  </div>
                  <SettingForm settingKey={r.key} kind={SETTING_KINDS[r.key] ?? "text"} initial={settingInputValue(r.key, r.value)} />
                </li>
              ))}
          </ul>
        </Card>
      ))}
    </div>
  );
}

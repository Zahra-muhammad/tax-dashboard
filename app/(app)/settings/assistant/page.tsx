import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { SlidingTabs } from "@/components/motion/SlidingTabs";
import { ButtonLink, Card, CardHeader, EmptyState, NoAccess, Pill, type PillTone } from "@/components/ui/basics";
import { OUTCOMES, type Outcome } from "@/lib/assistant/types";
import { userFor } from "@/lib/auth/session";
import { rowsOf } from "@/lib/data/must";
import { fmtDateTime } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Assistant log" };

const CHANGES: Outcome[] = ["proposed", "confirmed", "done", "failed", "cancelled", "undone"];
const FILTERS = [
  { key: "all", label: "All", outcomes: null },
  { key: "not_understood", label: "Didn’t understand", outcomes: ["not_understood"] },
  { key: "no_answer", label: "Didn’t know", outcomes: ["no_answer"] },
  { key: "changes", label: "Changes", outcomes: CHANGES },
] as const;

const OUTCOME: Record<Outcome, { label: string; tone: PillTone }> = {
  answered: { label: "Answered", tone: "grey" },
  asked: { label: "Asked back", tone: "grey" },
  proposed: { label: "Waiting for Confirm", tone: "blue" },
  not_understood: { label: "Didn’t understand", tone: "amber" },
  no_answer: { label: "Didn’t know", tone: "amber" },
  refused: { label: "Not allowed", tone: "grey" },
  confirmed: { label: "Confirmed", tone: "blue" },
  done: { label: "Confirmed and done", tone: "green" },
  failed: { label: "Confirmed, not done", tone: "red" },
  cancelled: { label: "Not confirmed", tone: "grey" },
  undone: { label: "Undone", tone: "amber" },
};

const row = z.object({
  id: z.uuid(),
  user_id: z.uuid(),
  question: z.string(),
  page: z.string().nullable(),
  engine: z.enum(["commands", "model"]),
  understood: z.record(z.string(), z.unknown()).nullable(),
  reply: z.object({ text: z.string(), card: z.object({ title: z.string() }).optional().catch(undefined) }),
  outcome: z.enum(OUTCOMES),
  result: z.object({ text: z.string() }).nullable().catch(null),
  created_at: z.string(),
});

/** What it took the sentence to mean: "assign · what: registration work · who: Sadaf" */
function meaning(u: Record<string, unknown> | null): string {
  if (!u) return "—";
  const said = Object.entries(u).filter(([k, v]) => k !== "intent" && k !== "dueKnown" && v !== null && v !== false && v !== "");
  return [String(u.intent ?? "").replace(/_/g, " "), ...said.map(([k, v]) => `${k.replace(/_/g, " ")}: ${String(v)}`)].filter(Boolean).join(" · ");
}

const STEP = 100;

export default async function AssistantLogPage({ searchParams }: PageProps<"/settings/assistant">) {
  const { allowed } = await userFor("settings-admin");
  if (!allowed) return <NoAccess area="The assistant log" who="the Admin" />;
  const sp = await searchParams;
  const filter = FILTERS.find((f) => f.key === sp.show) ?? FILTERS[0];
  const asked = Number(sp.limit);
  const limit = Number.isInteger(asked) ? Math.min(Math.max(asked, STEP), 900) : STEP;

  const supabase = await createClient();
  let query = supabase.from("assistant_turns").select("id, user_id, question, page, engine, understood, reply, outcome, result, created_at").is("archived_at", null).order("created_at", { ascending: false }).limit(limit + 1);
  if (filter.outcomes) query = query.in("outcome", [...filter.outcomes]);
  const [turnsRes, peopleRes] = await Promise.all([query, supabase.from("profiles").select("id, full_name")]);
  const all = z.array(row).parse(rowsOf(turnsRes));
  const names = new Map(rowsOf(peopleRes).map((p) => [String(p.id), String(p.full_name)]));
  const turns = all.slice(0, limit);

  return (
    <>
      <SlidingTabs
        label="Show"
        className="mb-4"
        items={FILTERS.map((f) => ({ key: f.key, href: f.key === "all" ? "/settings/assistant" : `/settings/assistant?show=${f.key}`, current: f.key === filter.key, label: f.label }))}
      />
      <Card>
        <CardHeader title="Assistant log" subtitle="Every question, what the assistant understood, and whether a change was confirmed. “Didn’t understand” and “Didn’t know” show what to add to the guide (docs/assistant-guide)." />
        {turns.length === 0 ? (
          <EmptyState title="Nothing here yet">Questions people ask the assistant will show here.</EmptyState>
        ) : (
          <ol className="divide-y divide-divider" data-testid="assistant-log">
            {turns.map((t) => (
              <li key={t.id} className="space-y-1.5 px-5 py-3 text-[13px]">
                <div className="flex flex-wrap items-center gap-2">
                  <Pill tone={OUTCOME[t.outcome].tone}>{OUTCOME[t.outcome].label}</Pill>
                  <span className="font-medium">{names.get(t.user_id) ?? "Former staff member"}</span>
                  <span className="text-muted">
                    · {fmtDateTime(t.created_at)} (Dubai){t.page ? ` · on ${t.page}` : ""}
                    {t.engine === "model" ? " · with the local model" : ""}
                  </span>
                </div>
                <p className="font-medium break-words">“{t.question}”</p>
                <p className="break-words text-muted">Understood: {meaning(t.understood)}</p>
                <details>
                  <summary className="cursor-pointer text-muted hover:text-ink">{t.reply.card ? t.reply.card.title : "Answer"}</summary>
                  <p className="mt-1 whitespace-pre-line text-muted">{t.reply.text}</p>
                </details>
                {t.result ? <p>{t.result.text}</p> : null}
              </li>
            ))}
          </ol>
        )}
      </Card>
      {all.length > limit ? (
        <p className="mt-4 text-center">
          <ButtonLink href={`/settings/assistant?${new URLSearchParams({ ...(filter.key === "all" ? {} : { show: filter.key }), limit: String(limit + STEP) })}`}>Show older</ButtonLink>
        </p>
      ) : null}
      <p className="mt-4 text-[12.5px] text-muted">
        Switch the assistant on or off in{" "}
        <Link href="/settings/general" className="underline hover:text-ink">
          Settings → General
        </Link>
        .
      </p>
    </>
  );
}

import type { Metadata } from "next";
import { z } from "zod";
import { confirmRuleAction } from "../actions";
import { NewRuleVersionForm } from "@/components/settings/forms";
import { Button, Card, CardHeader, NoAccess, Pill, UnconfirmedTag } from "@/components/ui/basics";
import { userFor } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { dubaiToday, formatDate, isoDate } from "@/lib/tax-rules/dates";
import { formatRuleValue } from "@/lib/tax-rules/format";
import { unitHint } from "@/lib/tax-rules/input";
import type { RuleUnit } from "@/lib/tax-rules/rules";
import { rowsOf } from "@/lib/data/must";

export const metadata: Metadata = { title: "Tax rules" };

const UNITS = ["fils", "basis_points", "months", "years", "days", "business_days", "count", "date", "month_day", "eur", "boolean"] as const;

const ruleSchema = z.object({
  id: z.uuid(),
  key: z.string(),
  category: z.string(),
  name: z.string(),
  value: z.string(),
  unit: z.enum(UNITS),
  explanation: z.string().nullable(),
  legal_reference: z.string(),
  source_url: z.string().nullable(),
  effective_from: z.string(),
  effective_to: z.string().nullable(),
  confirmed_by_tax_team: z.boolean(),
  confirmed_at: z.string().nullable(),
  reference_status: z.enum(["stated", "check_reference", "source_missing"]).catch("stated"),
});

const deadlineSchema = z.object({
  id: z.uuid(),
  description: z.string(),
  rule_type: z.string(),
  tax_rule_key: z.string().nullable(),
  confirmed_by_tax_team: z.boolean(),
  service: z.object({ code: z.string(), short_name: z.string() }),
});

const CATEGORIES: [string, string][] = [
  ["CT", "Corporate Tax"],
  ["VAT", "VAT"],
  ["PROCEDURES", "Tax procedures"],
  ["PENALTIES", "Administrative penalties"],
  ["TP", "Transfer pricing"],
  ["EINV", "E-invoicing"],
  ["P2", "Pillar Two (on hold: stored only)"],
];

function ConfirmButton({ id, table, confirmed }: { id: string; table: "tax_rules" | "deadline_rules"; confirmed: boolean }) {
  return (
    <form action={confirmRuleAction}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="table" value={table} />
      <input type="hidden" name="confirmed" value={confirmed ? "false" : "true"} />
      <Button type="submit" variant={confirmed ? "ghost" : "secondary"} className="h-8">
        {confirmed ? "Undo confirmation" : "Confirm"}
      </Button>
    </form>
  );
}

export default async function RulesPage() {
  // Pages render alongside their layout, so each page checks access itself.
  const { user, allowed } = await userFor("settings");
  if (!allowed) return <NoAccess area="Settings" who="the Admin and the Head of department" />;
  const supabase = await createClient();
  const [rulesRes, deadlinesRes] = await Promise.all([
    supabase.from("tax_rules").select("*").is("archived_at", null).order("key").order("effective_from"),
    supabase
      .from("deadline_rules")
      .select("id, description, rule_type, tax_rule_key, confirmed_by_tax_team, service:services(code, short_name)")
      .is("archived_at", null),
  ]);
  if (rulesRes.error) throw rulesRes.error;
  if (deadlinesRes.error) throw deadlinesRes.error;
  const rules = z.array(ruleSchema).parse(rowsOf(rulesRes));
  const deadlines = z
    .array(deadlineSchema)
    .parse(rowsOf(deadlinesRes))
    .sort((a, b) => a.service.code.localeCompare(b.service.code, "en", { numeric: true }));
  const today = dubaiToday();
  const isHead = user.role === "head";
  const isAdmin = user.role === "admin";
  const waiting = rules.filter((r) => !r.confirmed_by_tax_team).length;

  return (
    <div className="space-y-6">
      <Card className="px-5 py-4 text-[13px] text-muted">
        <p>
          Every deadline, threshold, rate and penalty in the app comes from these rules. A calculation always uses the version in force on
          the date that matters, never just the latest. {waiting > 0 ? <strong className="text-ink">{waiting} rules are not yet confirmed.</strong> : "All rules are confirmed."}
        </p>
        <p className="mt-1">
          {isHead
            ? "Check each rule against its source and press Confirm."
            : "Only an Admin can add a new version of a rule (it never overwrites the old one). The Head of department confirms rules."}
        </p>
      </Card>

      {CATEGORIES.map(([cat, label]) => {
        const list = rules.filter((r) => r.category === cat);
        if (list.length === 0) return null;
        return (
          <Card key={cat}>
            <CardHeader title={label} />
            <ul className="divide-y divide-divider">
              {list.map((r) => {
                const inForce = r.effective_from <= today && (r.effective_to === null || today <= r.effective_to);
                return (
                  <li key={r.id} id={`rule-${r.id}`} className="scroll-mt-4 px-5 py-4 target:bg-azure-soft" data-rule-key={r.key}>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="font-medium">{r.name}</p>
                        <p className="mt-0.5 text-[18px] font-semibold tabular-nums">{formatRuleValue(r.value, r.unit as RuleUnit)}</p>
                        {r.explanation ? <p className="mt-1 text-[13px] text-muted">{r.explanation}</p> : null}
                        <p className="mt-2 text-[12px] text-muted">
                          {r.legal_reference || <span className="font-medium text-red-fg">No legal reference yet</span>}
                          {r.source_url ? (
                            <>
                              {" · "}
                              <a href={r.source_url} target="_blank" rel="noreferrer" className="underline hover:text-ink">
                                Source
                              </a>
                            </>
                          ) : null}
                        </p>
                        <p className="mt-1 text-[12px] text-muted">
                          From {formatDate(isoDate(r.effective_from))}
                          {r.effective_to ? ` to ${formatDate(isoDate(r.effective_to))}` : " (no end date)"}
                          {!inForce ? " · not in force today" : ""}
                        </p>
                      </div>
                      <div className="flex flex-col items-end gap-2">
                        {r.confirmed_by_tax_team ? <Pill tone="green">Confirmed</Pill> : <UnconfirmedTag />}
                        {!r.confirmed_by_tax_team && r.reference_status === "check_reference" ? <Pill tone="amber">Check reference</Pill> : null}
                        {r.reference_status === "source_missing" ? <Pill tone="red">Source missing</Pill> : null}
                        {isHead ? <ConfirmButton id={r.id} table="tax_rules" confirmed={r.confirmed_by_tax_team} /> : null}
                      </div>
                    </div>
                    {isAdmin && r.effective_to === null ? (
                      <details className="mt-3">
                        <summary className="cursor-pointer text-[13px] text-muted hover:text-ink">Add a new version</summary>
                        <div className="mt-3 rounded-[10px] border border-line bg-canvas p-4">
                          <NewRuleVersionForm ruleKey={r.key} unit={r.unit} hint={unitHint(r.unit as RuleUnit)} />
                        </div>
                      </details>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </Card>
        );
      })}

      <Card>
        <CardHeader title="Deadline rules per service" subtitle="How each service's legal deadline is worked out. The number always comes from the tax rules above." />
        <ul className="divide-y divide-divider">
          {deadlines.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  {d.service.code} {d.service.short_name}
                </p>
                <p className="text-[13px] text-muted">{d.description}</p>
              </div>
              <div className="flex items-center gap-2">
                {d.confirmed_by_tax_team ? <Pill tone="green">Confirmed</Pill> : <UnconfirmedTag />}
                {isHead ? <ConfirmButton id={d.id} table="deadline_rules" confirmed={d.confirmed_by_tax_team} /> : null}
              </div>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

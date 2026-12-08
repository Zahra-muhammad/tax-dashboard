import type { Metadata } from "next";
import { archiveChecklistItemAction } from "../catalog-actions";
import { AddChecklistItemForm, DeadlineRuleForm, ServiceForm } from "@/components/settings/CatalogForms";
import { Button, Card, NoAccess, Pill, TaxDot, type TaxKey } from "@/components/ui/basics";
import { userFor } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { rowsOf } from "@/lib/data/must";

export const metadata: Metadata = { title: "Services" };

export default async function ServicesSettingsPage() {
  const { allowed } = await userFor("settings-admin");
  if (!allowed) return <NoAccess area="Service settings" who="the Admin" />;
  const supabase = await createClient();
  const [services, items, rules, ruleKeys] = await Promise.all([
    supabase.from("services").select("id, code, tax, name, short_name, default_fee_fils, scope_text, assumptions_text, exclusions_text, enabled, on_hold_reason").order("sort_order"),
    supabase.from("service_checklist_items").select("id, service_id, kind, label, required").is("archived_at", null).order("sort_order"),
    supabase.from("deadline_rules").select("id, service_id, rule_type, tax_rule_key, event_label, description").is("archived_at", null),
    supabase.from("tax_rules").select("key").is("archived_at", null),
  ]);
  const keys = [...new Set(rowsOf(ruleKeys).map((r) => String(r.key)))].sort();

  return (
    <div className="space-y-3">
      <p className="text-[13px] text-muted">Fees and wording here fill new proposals. Checklists are copied into new tasks. Each service’s legal deadline comes from a tax rule.</p>
      {rowsOf(services).map((s) => {
        const list = rowsOf(items).filter((i) => i.service_id === s.id);
        const rule = rowsOf(rules).find((r) => r.service_id === s.id);
        return (
          <Card key={String(s.id)}>
            <details>
              <summary className="flex cursor-pointer flex-wrap items-center gap-2 px-5 py-4">
                <TaxDot tax={s.tax as TaxKey} />
                <span className="font-medium">{String(s.code)} {String(s.name)}</span>
                {!s.enabled ? <Pill>{s.on_hold_reason ? "On hold" : "Off"}</Pill> : null}
                {s.default_fee_fils === null && s.enabled ? <Pill tone="amber">No default fee</Pill> : null}
                <span className="ml-auto text-[12px] text-muted">{list.length} checklist items</span>
              </summary>
              <div className="space-y-6 border-t border-line p-5">
                <ServiceForm
                  s={{
                    id: String(s.id),
                    default_fee: s.default_fee_fils === null ? "" : String(Number(s.default_fee_fils) / 100),
                    scope_text: s.scope_text,
                    assumptions_text: s.assumptions_text,
                    exclusions_text: s.exclusions_text,
                    enabled: s.enabled === true,
                  }}
                />
                <div>
                  <p className="mb-2 text-[13px] font-medium">Checklist (documents and information)</p>
                  <ul className="mb-3 divide-y divide-divider rounded-[10px] border border-line">
                    {list.map((i) => (
                      <li key={String(i.id)} className="flex items-center justify-between gap-2 px-3 py-2 text-[13px]">
                        <span>
                          <span className="text-muted">{i.kind === "document" ? "Doc" : "Info"} · </span>
                          {String(i.label)}
                          {!i.required ? <span className="text-faint"> (if applicable)</span> : null}
                        </span>
                        <form action={archiveChecklistItemAction}>
                          <input type="hidden" name="id" value={String(i.id)} />
                          <Button type="submit" variant="ghost" className="h-7 text-muted">Remove</Button>
                        </form>
                      </li>
                    ))}
                  </ul>
                  <AddChecklistItemForm serviceId={String(s.id)} />
                </div>
                {rule ? (
                  <div>
                    <p className="mb-2 text-[13px] font-medium">Legal deadline rule</p>
                    <DeadlineRuleForm
                      r={{ id: String(rule.id), rule_type: String(rule.rule_type), tax_rule_key: rule.tax_rule_key ? String(rule.tax_rule_key) : null, event_label: rule.event_label ? String(rule.event_label) : null, description: String(rule.description) }}
                      ruleKeys={keys}
                    />
                  </div>
                ) : null}
              </div>
            </details>
          </Card>
        );
      })}
    </div>
  );
}

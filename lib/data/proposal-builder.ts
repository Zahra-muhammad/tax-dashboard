import "server-only";
import type { TaxKey } from "@/components/ui/basics";
import { clientOptions } from "@/lib/data/lookups";
import { loadSettings, loadTaxRules, numberSetting } from "@/lib/data/rules";
import { createClient } from "@/lib/supabase/server";
import { addDays, dubaiToday } from "@/lib/tax-rules/dates";
import { intValue, ruleInForce } from "@/lib/tax-rules/rules";
import { rowsOf } from "./must";

/** Everything the proposal builder needs. */
export async function builderData() {
  const supabase = await createClient();
  const today = dubaiToday();
  const [clients, services, bundles, rules, settings] = await Promise.all([
    clientOptions(),
    supabase.from("services").select("id, code, name, tax, default_fee_fils, recurrence_frequency").eq("enabled", true).is("archived_at", null).order("sort_order"),
    supabase.from("bundles").select("id, name, active, items:bundle_items(service_id, quantity, archived_at)").eq("active", true).is("archived_at", null),
    loadTaxRules(supabase),
    loadSettings(supabase, ["min_fee_for_approval_fils", "proposal_validity_days"]),
  ]);
  const vat = ruleInForce(rules, "vat.rate.standard", today);
  return {
    clients,
    services: rowsOf(services).map((s) => ({
      id: String(s.id),
      code: String(s.code),
      name: String(s.name),
      tax: s.tax as TaxKey,
      default_fee_fils: s.default_fee_fils === null ? null : Number(s.default_fee_fils),
      per_vat_period: s.recurrence_frequency === "per_vat_period",
    })),
    bundles: rowsOf(bundles).map((b) => ({
      id: String(b.id),
      name: String(b.name),
      items: ((b.items as { service_id: string; quantity: number; archived_at: string | null }[] | null) ?? []).filter((i) => !i.archived_at).map((i) => ({ service_id: i.service_id, quantity: i.quantity })),
    })),
    vatRateBp: vat ? intValue(vat, "basis_points") : 0,
    vatMissing: !vat,
    minFeeFils: typeof settings.min_fee_for_approval_fils === "number" ? settings.min_fee_for_approval_fils : null,
    defaultValidUntil: addDays(today, numberSetting(settings, "proposal_validity_days", 30)),
  };
}

/**
 * The services ticked on "Add client" ("Send a proposal first"), as the builder's first lines.
 * A VAT return line counts one return per VAT period in a year (4 quarterly, 12 monthly);
 * everything else is 1. Staff can change any of it.
 */
export async function presetLines(
  clientId: string | undefined,
  serviceIds: string[],
  services: { id: string; per_vat_period: boolean }[],
): Promise<{ service_id: string; quantity: number }[]> {
  const known = serviceIds.filter((id) => services.some((s) => s.id === id));
  if (known.length === 0) return [];
  let vatPeriod: string | null = null;
  if (clientId && known.some((id) => services.find((s) => s.id === id)?.per_vat_period)) {
    const supabase = await createClient();
    const { data, error } = await supabase.from("clients").select("vat_tax_period").eq("id", clientId).maybeSingle();
    if (error) throw error;
    vatPeriod = data?.vat_tax_period ? String(data.vat_tax_period) : null;
  }
  return known.map((id) => {
    const perPeriod = services.find((s) => s.id === id)?.per_vat_period;
    return { service_id: id, quantity: perPeriod && vatPeriod === "monthly" ? 12 : perPeriod && vatPeriod === "quarterly" ? 4 : 1 };
  });
}

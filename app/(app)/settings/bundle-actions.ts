"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireArea } from "@/lib/auth/session";
import { friendlyError } from "@/lib/log-error";
import { createClient } from "@/lib/supabase/server";

export interface BundleState {
  ok?: boolean;
  error?: string;
}

export async function createBundleAction(_prev: BundleState, formData: FormData): Promise<BundleState> {
  await requireArea("settings-admin");
  const name = z.string().trim().min(3).max(120).safeParse(formData.get("name"));
  if (!name.success) return { error: "Give the bundle a name." };
  const services = formData.getAll("service_id").map(String);
  const qtys = formData.getAll("quantity").map((q) => Number(q));
  const items = services
    .map((s, i) => ({ service_id: s, quantity: qtys[i] ?? 1, sort_order: i }))
    .filter((i) => z.uuid().safeParse(i.service_id).success && Number.isInteger(i.quantity) && i.quantity >= 1 && i.quantity <= 120);
  if (items.length === 0) return { error: "Add at least one service." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("bundles").insert({ name: name.data, description: formData.get("description") ? String(formData.get("description")) : null }).select("id").single();
  if (error || !data) return { error: error?.message.includes("duplicate") ? "A bundle with this name exists." : friendlyError(error) };
  const { error: e2 } = await supabase.from("bundle_items").insert(items.map((i) => ({ ...i, bundle_id: data.id })));
  if (e2) return { error: friendlyError(e2) };
  revalidatePath("/settings/bundles");
  return { ok: true };
}

export async function archiveBundleAction(formData: FormData): Promise<void> {
  await requireArea("settings-admin");
  const supabase = await createClient();
  await supabase.from("bundles").update({ archived_at: new Date().toISOString(), active: false }).eq("id", z.uuid().parse(formData.get("id")));
  revalidatePath("/settings/bundles");
}

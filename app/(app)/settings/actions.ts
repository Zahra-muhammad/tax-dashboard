"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { passwordProblems } from "@/lib/auth/password-policy";
import { ROLES } from "@/lib/auth/permissions";
import { requireArea } from "@/lib/auth/session";
import { friendlyError, logError } from "@/lib/log-error";
import { emailNotificationsSoon } from "@/lib/notifications/deliver";
import { parseSettingInput } from "@/lib/settings-schema";
import { adminClientForRoles } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { isIsoDate } from "@/lib/tax-rules/dates";
import { parseRuleInput } from "@/lib/tax-rules/input";
import type { RuleUnit } from "@/lib/tax-rules/rules";

export interface ActionState {
  ok?: boolean;
  error?: string;
  message?: string;
  fieldErrors?: Record<string, string[] | undefined>;
}

// ------------------------------------------------------------------ settings
export async function updateSettingAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireArea("settings-admin");
  const key = String(formData.get("key") ?? "");
  let value: unknown;
  try {
    value = parseSettingInput(key, String(formData.get("value") ?? ""));
  } catch (error) {
    const message = error instanceof z.ZodError ? "Enter a whole number of 0 or more." : friendlyError(error);
    return { error: message };
  }
  const supabase = await createClient();
  // The database checks again that the caller is an Admin, and logs the change.
  const { error } = await supabase.rpc("update_setting", { p_key: key, p_value: value });
  if (error) {
    logError(error, { where: "update setting", key });
    return { error: friendlyError(error) };
  }
  revalidatePath("/settings/general");
  revalidatePath("/settings/approval");
  return { ok: true, message: "Saved" };
}

// --------------------------------------------------------------------- users
const newUserSchema = z.object({
  full_name: z.string().trim().min(2, "Enter the person's full name.").max(120),
  email: z.email("Enter a valid email address.").transform((e) => e.toLowerCase()),
  role: z.enum(ROLES),
  password: z.string(),
});

export async function createUserAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireArea("settings-admin");
  const parsed = newUserSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const problems = passwordProblems(parsed.data.password);
  if (problems.length > 0) return { fieldErrors: { password: problems } };

  const admin = await adminClientForRoles(["admin"]); // checks again that the caller is an Admin
  const { error } = await admin.auth.admin.createUser({
    email: parsed.data.email,
    password: parsed.data.password,
    email_confirm: true,
    // only the service role can set app_metadata, so nobody can give themselves a role
    app_metadata: { role: parsed.data.role, must_change_password: true },
    user_metadata: { full_name: parsed.data.full_name },
  });
  if (error) {
    logError(error, { where: "create user" });
    return { error: /already/i.test(error.message) ? "There is already an account with that email." : "We couldn't create the account." };
  }
  revalidatePath("/settings/users");
  return { ok: true, message: `Account created. Give ${parsed.data.full_name} the temporary password; they must change it when they first log in.` };
}

const updateUserSchema = z.object({
  id: z.uuid(),
  role: z.enum(ROLES).optional(),
  active: z.enum(["true", "false"]).optional(),
});

export async function updateUserAction(formData: FormData): Promise<void> {
  const me = await requireArea("settings-admin");
  const parsed = updateUserSchema.parse(Object.fromEntries(formData));
  if (parsed.id === me.id) throw new Error("You can't change your own role or access. Ask another Admin.");

  const supabase = await createClient();
  const changes: { role?: string; active?: boolean } = {};
  if (parsed.role) changes.role = parsed.role;
  if (parsed.active) changes.active = parsed.active === "true";
  const { error } = await supabase.from("profiles").update(changes).eq("id", parsed.id);
  if (error) throw new Error(friendlyError(error));

  const admin = await adminClientForRoles(["admin"]); // checks again that the caller is an Admin
  if (parsed.role) await admin.auth.admin.updateUserById(parsed.id, { app_metadata: { role: parsed.role } });
  if (parsed.active) {
    // a deactivated person can't log in at all (and the database already ignores them)
    await admin.auth.admin.updateUserById(parsed.id, { ban_duration: parsed.active === "true" ? "none" : "876000h" });
  }
  revalidatePath("/settings/users");
}

// ----------------------------------------------------------------- tax rules
const confirmSchema = z.object({ id: z.uuid(), confirmed: z.enum(["true", "false"]), table: z.enum(["tax_rules", "deadline_rules"]) });

export async function confirmRuleAction(formData: FormData): Promise<void> {
  const user = await requireArea("settings");
  if (user.role !== "head") throw new Error("Only the Head of department confirms rules.");
  const parsed = confirmSchema.parse(Object.fromEntries(formData));
  const supabase = await createClient();
  const { error } = await supabase
    .from(parsed.table)
    .update({ confirmed_by_tax_team: parsed.confirmed === "true" })
    .eq("id", parsed.id);
  if (error) throw new Error(friendlyError(error));
  emailNotificationsSoon();
  revalidatePath("/settings/rules");
}

const versionSchema = z.object({
  key: z.string().regex(/^[a-z0-9_.]+$/),
  unit: z.enum(["fils", "basis_points", "months", "years", "days", "business_days", "count", "date", "month_day", "eur", "boolean"]),
  value: z.string().min(1, "Enter the new value."),
  effective_from: z.string().refine(isIsoDate, "Enter the date it applies from (YYYY-MM-DD)."),
  legal_reference: z.string().trim().min(3, "Name the law or decision (and article)."),
  source_url: z.union([z.literal(""), z.url("Enter a full web address, starting with https://")]),
});

export async function createRuleVersionAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireArea("settings-admin");
  const parsed = versionSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };
  let stored: string;
  try {
    stored = parseRuleInput(parsed.data.unit as RuleUnit, parsed.data.value);
  } catch (error) {
    return { fieldErrors: { value: [error instanceof Error ? error.message : "Invalid value."] } };
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("create_tax_rule_version", {
    p_key: parsed.data.key,
    p_value: stored,
    p_effective_from: parsed.data.effective_from,
    p_legal_reference: parsed.data.legal_reference,
    p_source_url: parsed.data.source_url || null,
  });
  if (error) {
    logError(error, { where: "create rule version", key: parsed.data.key });
    return { error: friendlyError(error) };
  }
  emailNotificationsSoon();
  revalidatePath("/settings/rules");
  return { ok: true, message: "New version saved. It starts unconfirmed until the Head of department confirms it." };
}

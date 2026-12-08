import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { canAccess, ROLES, type Area } from "./permissions";

const profileSchema = z.object({
  id: z.uuid(),
  full_name: z.string(),
  email: z.string(),
  role: z.enum(ROLES),
  active: z.boolean(),
  must_change_password: z.boolean(),
});

export type CurrentUser = z.infer<typeof profileSchema>;

/**
 * The logged-in staff member (read once per request). Sends to /login when
 * there is no session or the account has been deactivated.
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser> => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) redirect("/login");

  const { data: row } = await supabase
    .from("profiles")
    .select("id, full_name, email, role, active, must_change_password")
    .eq("id", userId)
    .maybeSingle();
  const parsed = profileSchema.safeParse(row);
  if (!parsed.success || !parsed.data.active) redirect("/login?reason=inactive");
  return parsed.data;
});

/** For pages: the user, plus whether they may open this area. */
export async function userFor(area: Area): Promise<{ user: CurrentUser; allowed: boolean }> {
  const user = await getCurrentUser();
  return { user, allowed: canAccess(area, user.role) };
}

/** For Server Actions: throws if the caller may not use this area. */
export async function requireArea(area: Area): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!canAccess(area, user.role)) throw new Error("You don't have permission to do this.");
  return user;
}

"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { logError } from "@/lib/log-error";
import { createClient } from "@/lib/supabase/server";
import { canUseTwoStepLogin } from "@/lib/auth/permissions";

export interface EnrollState {
  error?: string;
  done?: boolean;
  factorId?: string;
  qrCode?: string;
  secret?: string;
}

async function requireHeadOrAdmin() {
  const user = await getCurrentUser();
  if (!canUseTwoStepLogin(user.role)) throw new Error("Two-step login is offered to the Admin and the Head of department.");
  return user;
}

/** Step 1: create an authenticator entry and show its QR code. */
export async function startMfaEnrollment(): Promise<EnrollState> {
  await requireHeadOrAdmin();
  const supabase = await createClient();
  // remove any half-finished setup first
  const { data: factors } = await supabase.auth.mfa.listFactors();
  for (const f of factors?.all ?? []) {
    if (f.status === "unverified") await supabase.auth.mfa.unenroll({ factorId: f.id });
  }
  const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: `FinApt Tax ${Date.now()}` });
  if (error || !data) {
    logError(error, { where: "mfa enroll" });
    return { error: "We couldn't start the setup. Please try again." };
  }
  return { factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret };
}

const confirmSchema = z.object({
  factorId: z.string().min(1),
  code: z.string().regex(/^\d{6}$/, "Enter the 6-digit code."),
});

/** Step 2: prove the app works by entering a code. */
export async function confirmMfaEnrollment(prev: EnrollState, formData: FormData): Promise<EnrollState> {
  await requireHeadOrAdmin();
  const parsed = confirmSchema.safeParse({
    factorId: formData.get("factorId"),
    code: String(formData.get("code") ?? "").replace(/\s/g, ""),
  });
  if (!parsed.success) return { ...prev, error: "Enter the 6-digit code from the app." };
  const supabase = await createClient();
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: parsed.data.factorId, code: parsed.data.code });
  if (error) return { ...prev, error: "That code didn't work. Try the newest code in the app." };
  revalidatePath("/account");
  return { done: true };
}

export async function removeMfa(formData: FormData): Promise<void> {
  await requireHeadOrAdmin();
  const factorId = z.string().min(1).parse(formData.get("factorId"));
  const supabase = await createClient();
  const { error } = await supabase.auth.mfa.unenroll({ factorId });
  if (error) throw new Error("Log in again with your code before switching two-step login off.");
  revalidatePath("/account");
}

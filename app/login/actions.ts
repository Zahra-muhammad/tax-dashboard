"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { newPasswordSchema } from "@/lib/auth/password-policy";
import { isLoginBlocked, recordLoginAttempt } from "@/lib/auth/rate-limit";
import { appUrl } from "@/lib/env";
import { logError } from "@/lib/log-error";
import { safeNextPath } from "@/lib/safe-redirect";
import { IDLE_COOKIE, idleCookieOptions } from "@/lib/auth/idle";
import { createClient } from "@/lib/supabase/server";

export interface FormState {
  error?: string;
  message?: string;
  fieldErrors?: Record<string, string[] | undefined>;
}

async function clientIp(): Promise<string | null> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip") ?? null;
}

async function markActive(): Promise<void> {
  const store = await cookies();
  store.set(IDLE_COOKIE, String(Date.now()), idleCookieOptions());
}

const signInSchema = z.object({
  email: z.email("Enter a valid email address."),
  password: z.string().min(1, "Enter your password."),
  next: z.string().optional(),
});

export async function signIn(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = signInSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
    next: formData.get("next") ?? undefined,
  });
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const { email, password } = parsed.data;
  const ip = await clientIp();

  try {
    const { blocked, windowMinutes } = await isLoginBlocked(email, ip);
    if (blocked) {
      return { error: `Too many failed attempts. Please wait ${windowMinutes} minutes and try again.` };
    }
  } catch (error) {
    logError(error, { where: "login rate limit" });
    return { error: "Login is unavailable right now. Please try again in a moment." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  await recordLoginAttempt(email, ip, !error).catch((e: unknown) => logError(e, { where: "record login attempt" }));
  if (error || !data.user) {
    // Same message whether the email exists or not.
    return { error: "That email and password don't match. Please try again." };
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("active, must_change_password")
    .eq("id", data.user.id)
    .maybeSingle();
  if (!profile || profile.active !== true) {
    await supabase.auth.signOut();
    return { error: "This account is not active. Please ask the Admin." };
  }

  await markActive();
  if (profile.must_change_password === true) redirect("/reset-password?first=1");

  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal?.nextLevel === "aal2" && aal.currentLevel !== "aal2") {
    redirect(`/login/mfa?next=${encodeURIComponent(safeNextPath(parsed.data.next))}`);
  }
  redirect(safeNextPath(parsed.data.next));
}

export async function signOut(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  const store = await cookies();
  store.delete(IDLE_COOKIE);
  redirect("/login?reason=signed-out");
}

const emailSchema = z.object({ email: z.email("Enter a valid email address.") });

export async function requestPasswordReset(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = emailSchema.safeParse({ email: formData.get("email") });
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const generic = {
    message: "If that address belongs to a FinApt staff account, we've sent a link to reset the password. It expires in 1 hour.",
  };

  const ip = await clientIp();
  try {
    const { blocked } = await isLoginBlocked(parsed.data.email, ip);
    if (blocked) return generic;
    await recordLoginAttempt(parsed.data.email, ip, false);
    const supabase = await createClient();
    await supabase.auth.resetPasswordForEmail(parsed.data.email, {
      redirectTo: `${appUrl()}/auth/confirm?next=/reset-password`,
    });
  } catch (error) {
    logError(error, { where: "password reset request" });
  }
  // Never reveal whether an account exists.
  return generic;
}

export async function updatePassword(_prev: FormState, formData: FormData): Promise<FormState> {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  const email = typeof claims?.claims?.email === "string" ? claims.claims.email : undefined;
  if (!userId) redirect("/login");

  const parsed = newPasswordSchema.safeParse({
    email,
    password: formData.get("password"),
    confirm: formData.get("confirm"),
  });
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };

  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) {
    logError(error, { where: "update password" });
    return { error: "We couldn't change your password. Please try again, or request a new reset link." };
  }
  await supabase.from("profiles").update({ must_change_password: false }).eq("id", userId);
  await markActive();
  redirect("/dashboard?password=changed");
}

const codeSchema = z.object({
  code: z.string().regex(/^\d{6}$/, "Enter the 6-digit code from your authenticator app."),
  next: z.string().optional(),
});

export async function verifyMfa(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = codeSchema.safeParse({ code: String(formData.get("code") ?? "").replace(/\s/g, ""), next: formData.get("next") ?? undefined });
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };

  const supabase = await createClient();
  const { data: factors, error: listError } = await supabase.auth.mfa.listFactors();
  const totp = factors?.totp.find((f) => f.status === "verified");
  if (listError || !totp) return { error: "No authenticator is set up for this account." };

  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: totp.id, code: parsed.data.code });
  if (error) return { error: "That code didn't work. Check the time on your phone and try the newest code." };
  await markActive();
  redirect(safeNextPath(parsed.data.next));
}

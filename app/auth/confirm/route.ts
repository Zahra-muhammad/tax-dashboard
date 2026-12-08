import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { IDLE_COOKIE, idleCookieOptions } from "@/lib/auth/idle";
import { safeNextPath } from "@/lib/safe-redirect";
import { createClient } from "@/lib/supabase/server";

/**
 * The link in the "reset your password" email lands here. It works with both
 * Supabase link styles:
 *   ?token_hash=...&type=recovery   (recommended email template, see README)
 *   ?code=...                       (default template, same browser only)
 */
const OTP_TYPES: readonly EmailOtpType[] = ["recovery", "invite", "email", "email_change", "magiclink", "signup"];

export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const next = safeNextPath(url.searchParams.get("next"), "/reset-password");
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type");
  const code = url.searchParams.get("code");
  const supabase = await createClient();

  let ok = false;
  if (tokenHash && type && (OTP_TYPES as readonly string[]).includes(type)) {
    const { error } = await supabase.auth.verifyOtp({ type: type as EmailOtpType, token_hash: tokenHash });
    ok = !error;
  } else if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    ok = !error;
  }

  const res = NextResponse.redirect(new URL(ok ? next : "/login?reason=link-expired", request.url));
  // a valid link logs the person in: start the 8-hour idle clock, like logging in does
  if (ok) res.cookies.set(IDLE_COOKIE, String(Date.now()), idleCookieOptions());
  return res;
}

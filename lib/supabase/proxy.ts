import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { IDLE_COOKIE, idleCookieOptions, idleExpired } from "@/lib/auth/idle";
import { previewEnabled, publicEnvOrNull } from "@/lib/env";

/**
 * Runs before every page request (see /proxy.ts):
 *  1. refreshes the Supabase session cookie,
 *  2. sends anyone not logged in to /login,
 *  3. logs staff out after 8 hours without activity,
 *  4. asks for the 2-step code when the account has two-factor login switched on.
 * Roles are checked again on every page and by the database, so this is only
 * the first, quick gate.
 */

export { IDLE_COOKIE } from "@/lib/auth/idle";
const PUBLIC_PATHS = ["/login", "/forgot-password", "/auth/confirm", "/setup"];
const MFA_PATH = "/login/mfa";
/** asked for by the page itself, not by the person */
const BACKGROUND_PATHS = ["/api/notifications"];

function isPublic(pathname: string): boolean {
  return PUBLIC_PATHS.some((p) => pathname === p || (pathname.startsWith(`${p}/`) && !pathname.startsWith(MFA_PATH)));
}

const PREVIEW_PREFIX = "/preview";

/**
 * Preview mode (no Supabase, `npm run dev` only). The normal addresses stay
 * the same (/dashboard, /clients ...), but are served by the pages in
 * app/preview, so every link in the app keeps working. Nobody logs in.
 */
export function previewRoute(request: NextRequest): NextResponse {
  const { pathname, search } = request.nextUrl;
  if (pathname === "/setup" || pathname.startsWith("/_next") || pathname.startsWith("/__nextjs")) return NextResponse.next();
  if (pathname === "/" || pathname === "/login") return NextResponse.redirect(new URL("/dashboard", request.url));
  // someone typed /preview/... directly: send them to the normal address
  if (pathname === PREVIEW_PREFIX || pathname.startsWith(`${PREVIEW_PREFIX}/`)) {
    const clean = pathname.slice(PREVIEW_PREFIX.length) || "/dashboard";
    return NextResponse.redirect(new URL(`${clean}${search}`, request.url));
  }
  const url = request.nextUrl.clone();
  url.pathname = `${PREVIEW_PREFIX}${pathname}`;
  return NextResponse.rewrite(url);
}

export async function updateSession(request: NextRequest): Promise<NextResponse> {
  const env = publicEnvOrNull();
  const { pathname, search } = request.nextUrl;

  if (!env) {
    // Supabase isn't set up yet. In `npm run dev`: the preview with fake data.
    if (previewEnabled()) return previewRoute(request);
    // Otherwise: show the setup page instead of crashing.
    if (pathname === "/setup") return NextResponse.next();
    return NextResponse.redirect(new URL("/setup", request.url));
  }

  let response = NextResponse.next({ request });
  const supabase = createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
        for (const [key, value] of Object.entries(headers ?? {})) response.headers.set(key, value);
      },
    },
  });

  // Do not put code between createServerClient and getClaims(): it refreshes the session.
  const { data } = await supabase.auth.getClaims();
  const loggedIn = Boolean(data?.claims?.sub);

  const redirect = (to: string): NextResponse => {
    const res = NextResponse.redirect(new URL(to, request.url));
    // keep any refreshed or cleared auth cookies
    for (const cookie of response.cookies.getAll()) res.cookies.set(cookie);
    return res;
  };

  if (!loggedIn) {
    if (isPublic(pathname) || pathname === MFA_PATH) {
      if (pathname === MFA_PATH) return redirect("/login");
      return response;
    }
    const next = encodeURIComponent(`${pathname}${search}`);
    return redirect(`/login?next=${next}`);
  }

  // 8 hours without activity (or no record of any): log out. Fixed by the brief, not a setting.
  const now = Date.now();
  const lastActive = request.cookies.get(IDLE_COOKIE)?.value;
  const last = Number(lastActive ?? "0");
  if (idleExpired(lastActive, now)) {
    await supabase.auth.signOut();
    const res = redirect("/login?reason=idle");
    res.cookies.delete(IDLE_COOKIE);
    return res;
  }

  // Two-factor login: if the account has it, the 6-digit code is required.
  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  const needsCode = aal?.nextLevel === "aal2" && aal.currentLevel !== "aal2";
  if (needsCode && pathname !== MFA_PATH) return redirect(MFA_PATH);
  if (!needsCode && pathname === MFA_PATH) return redirect("/dashboard");

  if (pathname === "/login" || pathname === "/") return redirect("/dashboard");

  // Remember activity (at most once a minute). The bell asks for news by itself, with nobody at the
  // desk: that never counts as activity, or an open tab would stay logged in for ever.
  if (now - last > 60_000 && !BACKGROUND_PATHS.includes(pathname)) {
    response.cookies.set(IDLE_COOKIE, String(now), idleCookieOptions());
  }
  return response;
}

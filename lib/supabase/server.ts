import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { publicEnv } from "@/lib/env";
import { currentVia } from "./via";

/**
 * Supabase client for Server Components, Server Actions and Route Handlers.
 * It acts AS THE LOGGED-IN PERSON, so Row Level Security applies to every query.
 * Create a new one per request; never share it.
 */
export async function createClient() {
  // read the request first: this marks the page as per-request (never built ahead of time)
  const cookieStore = await cookies();
  const env = publicEnv();
  const via = currentVia();
  return createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    // a change confirmed in the assistant: the audit log says so
    ...(via ? { global: { headers: { "x-finapt-via": via } } } : {}),
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) cookieStore.set(name, value, options);
        } catch {
          // Called from a Server Component, where cookies can't be written.
          // The proxy refreshes sessions, so this is safe to ignore.
        }
      },
    },
  });
}

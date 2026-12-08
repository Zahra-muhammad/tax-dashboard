"use client";

import { createBrowserClient } from "@supabase/ssr";

/**
 * Browser client, used only to upload files straight to private storage with a
 * one-time signed upload link. Everything else happens on the server.
 */
export function createBrowserSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("Supabase is not configured.");
  return createBrowserClient(url, key);
}

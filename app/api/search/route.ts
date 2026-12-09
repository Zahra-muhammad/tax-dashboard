import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { isRole } from "@/lib/auth/permissions";
import { searchEverything } from "@/lib/search/everything";
import { createClient } from "@/lib/supabase/server";
import { dubaiToday } from "@/lib/tax-rules/dates";

const querySchema = z.object({ q: z.string().trim().min(1).max(100) });
const profileSchema = z.object({ role: z.string(), active: z.boolean() });

/**
 * The search box in the menu: clients, contacts, services, tasks, proposals,
 * invoices, documents and dates (Admin and Head: also tax rules and the team).
 * Reads as the logged-in person (their row rules apply).
 */
export async function GET(request: NextRequest) {
  const parsed = querySchema.safeParse({ q: request.nextUrl.searchParams.get("q") ?? "" });
  if (!parsed.success) return NextResponse.json({ groups: [] });
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (!userId) return NextResponse.json({ error: "Please log in" }, { status: 401 });
  // the role decides which groups are searched (the database's row rules still apply)
  const { data: me } = await supabase.from("profiles").select("role, active").eq("id", userId).maybeSingle();
  const profile = profileSchema.safeParse(me);
  if (!profile.success || !profile.data.active || !isRole(profile.data.role)) return NextResponse.json({ error: "Please log in" }, { status: 401 });
  try {
    const groups = await searchEverything(supabase, parsed.data.q, dubaiToday(), profile.data.role);
    return NextResponse.json({ groups }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Search isn't working right now. Please try again." }, { status: 500 });
  }
}

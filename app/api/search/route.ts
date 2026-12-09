import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { searchEverything } from "@/lib/search/everything";
import { createClient } from "@/lib/supabase/server";
import { dubaiToday } from "@/lib/tax-rules/dates";

const querySchema = z.object({ q: z.string().trim().min(1).max(100) });

/**
 * The search box in the menu: clients, contacts, services, tasks, proposals,
 * invoices and dates. Reads as the logged-in person (their row rules apply).
 */
export async function GET(request: NextRequest) {
  const parsed = querySchema.safeParse({ q: request.nextUrl.searchParams.get("q") ?? "" });
  if (!parsed.success) return NextResponse.json({ groups: [] });
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return NextResponse.json({ error: "Please log in" }, { status: 401 });
  try {
    const groups = await searchEverything(supabase, parsed.data.q, dubaiToday());
    return NextResponse.json({ groups }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Search isn't working right now. Please try again." }, { status: 500 });
  }
}

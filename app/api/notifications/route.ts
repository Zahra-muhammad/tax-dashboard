import { NextResponse } from "next/server";
import { logError } from "@/lib/log-error";
import { loadNotificationCounts, loadNotifications } from "@/lib/notifications/data";
import { BELL_LIMIT } from "@/lib/notifications/types";
import { createClient } from "@/lib/supabase/server";

/** What the bell shows: my newest notifications and how many are unread. Reads as the logged-in person. */
export async function GET() {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return NextResponse.json({ error: "Please log in" }, { status: 401 });
  try {
    const [items, counts] = await Promise.all([loadNotifications(supabase, "all", BELL_LIMIT), loadNotificationCounts(supabase)]);
    return NextResponse.json({ items, counts }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    logError(error, { where: "notifications api" });
    return NextResponse.json({ error: "Notifications aren't available right now." }, { status: 500 });
  }
}

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { logError } from "@/lib/log-error";
import { createClient } from "@/lib/supabase/server";

const bodySchema = z.object({ ids: z.array(z.uuid()).min(1).max(200).nullable() });

/** Marks my notifications as read: the ones listed, or all of them (ids = null). Never anyone else's. */
export async function POST(request: NextRequest) {
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Not understood" }, { status: 400 });
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return NextResponse.json({ error: "Please log in" }, { status: 401 });
  const { error } = await supabase.rpc("mark_notifications_read", { p_ids: parsed.data.ids });
  if (error) {
    logError(error, { where: "mark notifications read" });
    return NextResponse.json({ error: "That couldn't be saved." }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}

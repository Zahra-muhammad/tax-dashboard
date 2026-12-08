import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { DOCUMENT_BUCKET } from "@/lib/documents";
import { createClient } from "@/lib/supabase/server";

/**
 * Opens a client document through a signed link that expires (setting
 * signed_url_seconds, 10 minutes). The bucket is private, so this is the only
 * way to see a file.
 */
export async function GET(_request: NextRequest, { params }: RouteContext<"/api/documents/[id]">) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return new NextResponse("Not found", { status: 404 });
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return new NextResponse("Please log in", { status: 401 });

  const [{ data: doc }, { data: setting }] = await Promise.all([
    supabase.from("client_documents").select("file_path").eq("id", id).maybeSingle(),
    supabase.from("settings").select("value").eq("key", "signed_url_seconds").maybeSingle(),
  ]);
  if (!doc?.file_path) return new NextResponse("Not found", { status: 404 });
  const seconds = typeof setting?.value === "number" && setting.value > 0 ? setting.value : 600;
  const { data, error } = await supabase.storage.from(DOCUMENT_BUCKET).createSignedUrl(String(doc.file_path), seconds);
  if (error || !data?.signedUrl) return new NextResponse("This file couldn't be opened.", { status: 404 });
  return NextResponse.redirect(data.signedUrl, { status: 307, headers: { "Cache-Control": "no-store" } });
}

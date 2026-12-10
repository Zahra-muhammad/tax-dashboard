import { NextResponse } from "next/server";
import { loadPlanServices } from "@/lib/data/client-plan";
import { rowsOf } from "@/lib/data/must";
import { xlsxResponse } from "@/lib/http";
import { writeGrids } from "@/lib/import/excel";
import { templateSheets } from "@/lib/import/work";
import { createClient } from "@/lib/supabase/server";

/** The Excel file to fill in for "Bring in your clients": empty sheets, how to fill them in, the service codes and staff names. */
export async function GET() {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return new NextResponse("Please log in", { status: 401 });
  const [services, staff] = await Promise.all([
    loadPlanServices(supabase),
    supabase.from("profiles").select("full_name").eq("active", true).is("archived_at", null).order("full_name"),
  ]);
  const people = rowsOf(staff).map((p) => ({ label: String(p.full_name) }));
  return xlsxResponse(writeGrids(templateSheets(services, people)), "finapt-clients-template");
}

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { workingPaperFile } from "@/lib/calculator/papers";
import { periodEndFor } from "@/lib/calculator/recompute";
import { loadCalculation, loadCalculatorRules } from "@/lib/data/calculator";
import { createClient } from "@/lib/supabase/server";
import { dubaiToday } from "@/lib/tax-rules/dates";

/** Working papers for a saved calculation version, as the calculator's Excel file. */
export async function GET(_request: NextRequest, { params }: RouteContext<"/api/calculations/[id]/xlsx">) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return new NextResponse("Not found", { status: 404 });
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return new NextResponse("Please log in", { status: 401 });
  const calc = await loadCalculation(supabase, id);
  if (!calc) return new NextResponse("Not found", { status: 404 });
  const rules = await loadCalculatorRules(supabase);
  const file = workingPaperFile(calc.workspace, rules, periodEndFor(calc.workspace, calc.periodEnd, dubaiToday()));
  return new Response(new Uint8Array(file.bytes), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${file.fileName.replace(/"/g, "")}"`,
      "Cache-Control": "no-store",
    },
  });
}

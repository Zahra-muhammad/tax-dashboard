import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { clientReportFile } from "@/lib/calculator/papers";
import { periodEndFor } from "@/lib/calculator/recompute";
import { loadCalculation, loadCalculatorRules } from "@/lib/data/calculator";
import { pdfResponse } from "@/lib/http";
import { createClient } from "@/lib/supabase/server";
import { dubaiToday } from "@/lib/tax-rules/dates";

/** The calculator's PDF report for a saved calculation version. */
export async function GET(_request: NextRequest, { params }: RouteContext<"/api/calculations/[id]/pdf">) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return new NextResponse("Not found", { status: 404 });
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return new NextResponse("Please log in", { status: 401 });
  const calc = await loadCalculation(supabase, id);
  if (!calc) return new NextResponse("Not found", { status: 404 });
  const rules = await loadCalculatorRules(supabase);
  const file = clientReportFile(calc.workspace, rules, periodEndFor(calc.workspace, calc.periodEnd, dubaiToday()));
  return pdfResponse(file.bytes, file.fileName.replace(/"/g, ""));
}

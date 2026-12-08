import { renderToBuffer } from "@react-pdf/renderer";
import { NextResponse, type NextRequest } from "next/server";
import { userFor } from "@/lib/auth/session";
import { loadMonthlyReport, loadPeople } from "@/lib/data/team";
import { fmtDateTime } from "@/lib/format";
import { pdfResponse, xlsxResponse } from "@/lib/http";
import { writeWorkbook } from "@/lib/import/excel";
import { MonthlyReportPdf } from "@/lib/pdf/MonthlyReportPdf";
import { createClient } from "@/lib/supabase/server";
import { isMonth, reportSheets } from "@/lib/team/report";

/** The monthly report as Excel (default) or PDF (?format=pdf). Head and Admin only. */
export async function GET(request: NextRequest) {
  const { allowed } = await userFor("team");
  if (!allowed) return new NextResponse("Only the Head of department and the Admin can download reports.", { status: 403 });
  const month = request.nextUrl.searchParams.get("month");
  if (!isMonth(month)) return new NextResponse("Choose a month like 2026-11.", { status: 400 });
  const supabase = await createClient();
  const people = await loadPeople(supabase);
  const report = await loadMonthlyReport(supabase, month, new Map(people.map((p) => [p.id, p.full_name])));
  if (request.nextUrl.searchParams.get("format") === "pdf") {
    return pdfResponse(await renderToBuffer(<MonthlyReportPdf report={report} generatedAt={fmtDateTime(new Date().toISOString())} />), `monthly-report-${month}.pdf`);
  }
  return xlsxResponse(writeWorkbook(reportSheets(report)), `monthly-report-${month}`);
}

import { renderToBuffer } from "@react-pdf/renderer";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { loadFullProposal } from "@/lib/data/proposals";
import { pdfResponse } from "@/lib/http";
import { ProposalPdf } from "@/lib/pdf/ProposalPdf";
import { createClient } from "@/lib/supabase/server";
import { dubaiToday, formatDate } from "@/lib/tax-rules/dates";

/**
 * Preview the proposal as the A4 summary PDF (with page numbers). CT return filing proposals
 * download in the approved design instead: ../pdf and ../pptx.
 */
export async function GET(_request: NextRequest, { params }: RouteContext<"/api/proposals/[id]/summary-pdf">) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return new NextResponse("Not found", { status: 404 });
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return new NextResponse("Please log in", { status: 401 });
  const p = await loadFullProposal(supabase, id);
  if (!p) return new NextResponse("Not found", { status: 404 });
  const buffer = await renderToBuffer(<ProposalPdf p={p} issuedOn={formatDate(dubaiToday())} />);
  return pdfResponse(buffer, `${p.ref_no}.pdf`);
}

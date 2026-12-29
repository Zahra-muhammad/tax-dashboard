import type { NextRequest } from "next/server";
import { z } from "zod";
import { buildProposalPdf } from "@/lib/proposals/document/build-pdf";
import { documentResponse, proposalDocForDownload } from "@/lib/proposals/document/download";

// Built on our own server (react-pdf, the fonts and pictures in proposal-template/): nothing is
// sent anywhere else. The region is vercel.json's "regions" (bom1), next to the database.
export const runtime = "nodejs";

/** "Download PDF": a CT return filing proposal in the approved design (14 pages, 960 × 540 pt). */
export async function GET(_request: NextRequest, { params }: RouteContext<"/api/proposals/[id]/pdf">) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return new Response("Not found", { status: 404 });
  const doc = await proposalDocForDownload(id);
  if (!doc.ok) return doc.response;
  const bytes = await buildProposalPdf(doc.data);
  return documentResponse(bytes, "application/pdf", doc.data, "pdf");
}

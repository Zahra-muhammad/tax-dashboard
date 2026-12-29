import type { NextRequest } from "next/server";
import { z } from "zod";
import { buildProposalPptx } from "@/lib/proposals/document/build-pptx";
import { documentResponse, PPTX_TYPE, proposalDocForDownload } from "@/lib/proposals/document/download";

// Built on our own server (pptxgenjs, the pictures in proposal-template/): nothing is sent
// anywhere else. The region is vercel.json's "regions" (bom1), next to the database.
export const runtime = "nodejs";

/** "Download PowerPoint": a CT return filing proposal in the approved design (14 slides). */
export async function GET(_request: NextRequest, { params }: RouteContext<"/api/proposals/[id]/pptx">) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return new Response("Not found", { status: 404 });
  const doc = await proposalDocForDownload(id);
  if (!doc.ok) return doc.response;
  const bytes = await buildProposalPptx(doc.data);
  return documentResponse(bytes, PPTX_TYPE, doc.data, "pptx");
}

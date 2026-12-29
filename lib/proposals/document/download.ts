import "server-only";
import { loadFullProposal } from "@/lib/data/proposals";
import { createClient } from "@/lib/supabase/server";
import { dubaiToday } from "@/lib/tax-rules/dates";
import { attachmentHeader, isCtFilingProposal, proposalDocData, proposalFileBase, type ProposalDocData } from "./data";

type Loaded = { ok: true; data: ProposalDocData } | { ok: false; response: Response };

const text = (body: string, status: number) =>
  new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });

/**
 * The checks every proposal download makes after the route has checked the id (like the other
 * file routes): a logged-in person, and a proposal they may read (RLS decides, reading as them).
 * Then the document data, or why it can't be made yet.
 */
export async function proposalDocForDownload(id: string): Promise<Loaded> {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return { ok: false, response: text("Please log in", 401) };
  const p = await loadFullProposal(supabase, id);
  if (!p) return { ok: false, response: text("Not found", 404) };
  if (!isCtFilingProposal(p.lines)) {
    return { ok: false, response: text("This design is for CT return filing proposals only. Use Preview PDF on the proposal's page.", 409) };
  }
  const doc = proposalDocData(p, dubaiToday());
  if (!doc.ok) return { ok: false, response: text(`The document can't be made yet. ${doc.problems.join(" ")}`, 409) };
  return { ok: true, data: doc.data };
}

export const PPTX_TYPE = "application/vnd.openxmlformats-officedocument.presentationml.presentation";

/** "CT Filing Proposal - <client>.pdf" / ".pptx", as a download. */
export function documentResponse(bytes: Uint8Array, contentType: string, d: ProposalDocData, extension: "pdf" | "pptx"): Response {
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": contentType,
      "Content-Disposition": attachmentHeader(`${proposalFileBase(d.clientName)}.${extension}`),
      "Cache-Control": "no-store",
    },
  });
}

import { renderToBuffer } from "@react-pdf/renderer";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { loadInvoice } from "@/lib/data/invoices";
import { pdfResponse } from "@/lib/http";
import { creditNoteDocument, documentFileName, draftInvoiceDocument, invoiceDocument } from "@/lib/pdf/invoice-doc";
import { TaxInvoicePdf } from "@/lib/pdf/TaxInvoicePdf";
import { createClient } from "@/lib/supabase/server";

/**
 * The tax invoice as a PDF, or one of its credit notes (?credit_note=<id>). Not raised yet = a
 * draft, marked as one. Opens in the browser; with ?save=1 it is saved to the computer.
 */
export async function GET(request: NextRequest, { params }: RouteContext<"/api/invoices/[id]/pdf">) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return new NextResponse("Not found", { status: 404 });
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return new NextResponse("Please log in", { status: 401 });
  const inv = await loadInvoice(supabase, id);
  if (!inv) return new NextResponse("Not found", { status: 404 });

  const open = request.nextUrl.searchParams.get("save") !== "1";
  const cnId = request.nextUrl.searchParams.get("credit_note");
  if (cnId) {
    const cn = inv.creditNotes.find((c) => c.id === cnId);
    if (!cn) return new NextResponse("Not found", { status: 404 });
    const note = creditNoteDocument(inv, cn);
    return pdfResponse(await renderToBuffer(<TaxInvoicePdf doc={note} />), documentFileName(note), open);
  }
  const doc = invoiceDocument(inv) ?? draftInvoiceDocument(inv);
  if (!doc) return new NextResponse("There is no invoice for this: the work was marked as not charged.", { status: 409 });
  return pdfResponse(await renderToBuffer(<TaxInvoicePdf doc={doc} />), documentFileName(doc), open);
}

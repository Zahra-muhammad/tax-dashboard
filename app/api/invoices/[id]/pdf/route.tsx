import { renderToBuffer } from "@react-pdf/renderer";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { loadInvoice } from "@/lib/data/invoices";
import { pdfResponse } from "@/lib/http";
import { creditNoteDocument, invoiceDocument } from "@/lib/pdf/invoice-doc";
import { TaxInvoicePdf } from "@/lib/pdf/TaxInvoicePdf";
import { createClient } from "@/lib/supabase/server";

/** The tax invoice PDF, or one of its credit notes (?credit_note=<id>). */
export async function GET(request: NextRequest, { params }: RouteContext<"/api/invoices/[id]/pdf">) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return new NextResponse("Not found", { status: 404 });
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return new NextResponse("Please log in", { status: 401 });
  const inv = await loadInvoice(supabase, id);
  if (!inv) return new NextResponse("Not found", { status: 404 });

  const cnId = request.nextUrl.searchParams.get("credit_note");
  if (cnId) {
    const cn = inv.creditNotes.find((c) => c.id === cnId);
    if (!cn) return new NextResponse("Not found", { status: 404 });
    return pdfResponse(await renderToBuffer(<TaxInvoicePdf doc={creditNoteDocument(inv, cn)} />), `${cn.credit_note_no}.pdf`);
  }
  const doc = invoiceDocument(inv);
  if (!doc) return new NextResponse("This invoice hasn't been raised yet.", { status: 409 });
  return pdfResponse(await renderToBuffer(<TaxInvoicePdf doc={doc} />), `${doc.number}.pdf`);
}

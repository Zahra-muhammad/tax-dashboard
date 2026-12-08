import { dubaiToday } from "@/lib/tax-rules/dates";

/** An .xlsx download response. */
export function xlsxResponse(bytes: Uint8Array, baseName: string): Response {
  const body = new Uint8Array(bytes);
  return new Response(body, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${baseName}-${dubaiToday()}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}

export function pdfResponse(bytes: Uint8Array | Buffer, fileName: string, inline = true): Response {
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${fileName}"`,
      "Cache-Control": "no-store",
    },
  });
}

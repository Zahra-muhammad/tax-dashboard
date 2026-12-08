import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import { formatAed } from "@/lib/money";
import { formatBasisPoints } from "@/lib/tax-rules/format";

/**
 * A UAE tax invoice (or tax credit note) with every required field:
 * "Tax Invoice", supplier name, address and TRN, sequential number, issue
 * date, date of supply, customer name, address and TRN (if registered),
 * description, amount before VAT, VAT rate and VAT amount in AED, and total.
 */
export interface TaxDocument {
  kind: "invoice" | "credit_note";
  number: string;
  issuedOn: string;
  dateOfSupply: string | null;
  dueOn: string | null;
  supplier: { name: string; address: string | null; trn: string | null };
  customer: { name: string; address: string | null; trn: string | null };
  description: string;
  amountFils: number;
  vatRateBp: number;
  vatFils: number;
  totalFils: number;
  /** credit notes: the invoice it corrects, and why */
  reference?: string | null;
  reason?: string | null;
}

const s = StyleSheet.create({
  page: { padding: 48, fontSize: 10, fontFamily: "Helvetica", color: "#1C1C1E", lineHeight: 1.45 },
  title: { fontSize: 20, fontFamily: "Helvetica-Bold", marginBottom: 2 },
  muted: { color: "#6E6E73" },
  label: { color: "#6E6E73", fontSize: 8, textTransform: "uppercase", marginBottom: 2 },
  box: { width: "48%" },
  row: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 5, borderBottomWidth: 0.5, borderBottomColor: "#ECECE8" },
  bold: { fontFamily: "Helvetica-Bold" },
  footer: { position: "absolute", bottom: 24, left: 48, right: 48, fontSize: 8, color: "#A1A1A6", flexDirection: "row", justifyContent: "space-between" },
});

export function TaxInvoicePdf({ doc }: { doc: TaxDocument }) {
  const title = doc.kind === "invoice" ? "Tax Invoice" : "Tax Credit Note";
  return (
    <Document title={`${title} ${doc.number}`} author={doc.supplier.name}>
      <Page size="A4" style={s.page}>
        <Text style={s.title}>{title}</Text>
        <Text style={s.muted}>{doc.number}</Text>

        <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 20 }}>
          <View style={s.box}>
            <Text style={s.label}>From</Text>
            <Text style={s.bold}>{doc.supplier.name}</Text>
            <Text>{doc.supplier.address ?? "Address to be set in Settings"}</Text>
            <Text>TRN: {doc.supplier.trn ?? "to be set in Settings"}</Text>
          </View>
          <View style={s.box}>
            <Text style={s.label}>To</Text>
            <Text style={s.bold}>{doc.customer.name}</Text>
            {doc.customer.address ? <Text>{doc.customer.address}</Text> : null}
            {doc.customer.trn ? <Text>TRN: {doc.customer.trn}</Text> : null}
          </View>
        </View>

        <View style={{ flexDirection: "row", gap: 24, marginTop: 16 }}>
          <View><Text style={s.label}>Issue date</Text><Text>{doc.issuedOn}</Text></View>
          {doc.dateOfSupply ? <View><Text style={s.label}>Date of supply</Text><Text>{doc.dateOfSupply}</Text></View> : null}
          {doc.dueOn ? <View><Text style={s.label}>Due date</Text><Text>{doc.dueOn}</Text></View> : null}
          {doc.reference ? <View><Text style={s.label}>Original invoice</Text><Text>{doc.reference}</Text></View> : null}
        </View>

        <View style={{ marginTop: 24 }}>
          <View style={[s.row, { borderBottomColor: "#1C1C1E" }]}>
            <Text style={s.bold}>Description</Text>
            <Text style={s.bold}>Amount (AED)</Text>
          </View>
          <View style={s.row}>
            <Text style={{ width: "75%" }}>{doc.description}{doc.reason ? `\nReason: ${doc.reason}` : ""}</Text>
            <Text>{formatAed(doc.amountFils)}</Text>
          </View>
          <View style={s.row}><Text>Amount before VAT</Text><Text>{formatAed(doc.amountFils)}</Text></View>
          <View style={s.row}><Text>VAT rate</Text><Text>{formatBasisPoints(doc.vatRateBp)}</Text></View>
          <View style={s.row}><Text>VAT amount</Text><Text>{formatAed(doc.vatFils)}</Text></View>
          <View style={[s.row, { borderBottomWidth: 0, borderTopWidth: 1, borderTopColor: "#1C1C1E" }]}>
            <Text style={s.bold}>Total{doc.kind === "credit_note" ? " credited" : ""}</Text>
            <Text style={s.bold}>{formatAed(doc.totalFils)}</Text>
          </View>
        </View>

        <View style={s.footer} fixed>
          <Text>{doc.supplier.name} · {title} {doc.number}</Text>
          <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}

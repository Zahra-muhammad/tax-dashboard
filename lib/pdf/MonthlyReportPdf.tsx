import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import { formatAed } from "@/lib/money";
import { TAXES, type MonthlyReport } from "@/lib/team/report";

const s = StyleSheet.create({
  page: { padding: 40, fontSize: 9, fontFamily: "Helvetica", color: "#1C1C1E", lineHeight: 1.4 },
  title: { fontSize: 16, fontFamily: "Helvetica-Bold" },
  h2: { fontSize: 11, fontFamily: "Helvetica-Bold", marginTop: 16, marginBottom: 4 },
  muted: { color: "#6E6E73" },
  row: { flexDirection: "row", paddingVertical: 3, borderBottomWidth: 0.5, borderBottomColor: "#ECECE8" },
  th: { fontFamily: "Helvetica-Bold", color: "#6E6E73" },
  bold: { fontFamily: "Helvetica-Bold" },
  footer: { position: "absolute", bottom: 20, left: 40, right: 40, fontSize: 7, color: "#A1A1A6", flexDirection: "row", justifyContent: "space-between" },
});

export function MonthlyReportPdf({ report: r, generatedAt }: { report: MonthlyReport; generatedAt: string }) {
  const kv: [string, string][] = [
    ["Tasks filed", String(r.filedTotal)],
    ["Invoices issued", String(r.invoiced.count)],
    ["Invoiced before VAT", formatAed(r.invoiced.amountFils)],
    ["VAT invoiced", formatAed(r.invoiced.vatFils)],
    ["Credit notes (before VAT)", formatAed(r.credited.amountFils)],
    ["Net revenue invoiced (before VAT)", formatAed(r.netInvoicedFils)],
    ["Payments received", formatAed(r.received.totalFils)],
  ];
  return (
    <Document title={`Monthly report ${r.label}`} author="FinApt Tax">
      <Page size="A4" style={s.page}>
        <Text style={s.title}>Monthly report · {r.label}</Text>
        <Text style={s.muted}>FinApt Group · Tax Department · generated {generatedAt}</Text>

        <Text style={s.h2}>Summary</Text>
        <View style={{ width: "65%" }}>
          {kv.map(([k, v]) => (
            <View key={k} style={[s.row, { justifyContent: "space-between" }]}><Text>{k}</Text><Text style={s.bold}>{v}</Text></View>
          ))}
        </View>

        <Text style={s.h2}>Tasks filed per person and per tax</Text>
        {r.filedByPerson.length === 0 ? <Text style={s.muted}>Nothing filed this month.</Text> : (
          <View>
            <View style={s.row}>
              <Text style={[s.th, { width: "35%" }]}>Person</Text>
              {TAXES.map((t) => <Text key={t} style={[s.th, { width: "11%", textAlign: "right" }]}>{t}</Text>)}
              <Text style={[s.th, { width: "10%", textAlign: "right" }]}>Total</Text>
            </View>
            {[...r.filedByPerson, { name: "All", byTax: r.filedByTax, total: r.filedTotal }].map((p) => (
              <View key={p.name} style={s.row}>
                <Text style={[{ width: "35%" }, p.name === "All" ? s.bold : {}]}>{p.name}</Text>
                {TAXES.map((t) => <Text key={t} style={{ width: "11%", textAlign: "right" }}>{p.byTax[t]}</Text>)}
                <Text style={[s.bold, { width: "10%", textAlign: "right" }]}>{p.total}</Text>
              </View>
            ))}
          </View>
        )}

        <Text style={s.h2}>Invoices issued ({r.invoiceList.length})</Text>
        {r.invoiceList.length === 0 ? <Text style={s.muted}>No invoices issued this month.</Text> : r.invoiceList.map((i) => (
          <View key={i.invoice_no ?? i.client_name} style={s.row} wrap={false}>
            <Text style={{ width: "22%" }}>{i.invoice_no}</Text>
            <Text style={{ width: "38%" }}>{i.client_name}</Text>
            <Text style={{ width: "14%" }}>{i.issued_at}</Text>
            <Text style={{ width: "26%", textAlign: "right" }}>{formatAed(i.total_fils)}</Text>
          </View>
        ))}

        <Text style={s.h2}>Payments received ({r.paymentList.length})</Text>
        {r.paymentList.length === 0 ? <Text style={s.muted}>No payments received this month.</Text> : r.paymentList.map((p, idx) => (
          <View key={`${p.paid_at}-${idx}`} style={s.row} wrap={false}>
            <Text style={{ width: "16%" }}>{p.paid_at}</Text>
            <Text style={{ width: "44%" }}>{p.client_name}</Text>
            <Text style={{ width: "20%" }}>{p.invoice_no ?? ""}</Text>
            <Text style={{ width: "20%", textAlign: "right" }}>{formatAed(p.amount_fils)}</Text>
          </View>
        ))}

        <View style={s.footer} fixed>
          <Text>Internal report · FinApt Tax</Text>
          <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}

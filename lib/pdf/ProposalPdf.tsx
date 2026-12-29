import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import type { FullProposal } from "@/lib/data/proposals";
import { fmtDate } from "@/lib/format";
import { formatAed } from "@/lib/money";
import { PAYMENT_TERM_LABELS } from "@/lib/proposals/plan";
import { formatBasisPoints } from "@/lib/tax-rules/format";
import { MONTHS } from "@/lib/clients/schema";

const s = StyleSheet.create({
  page: { paddingTop: 48, paddingBottom: 56, paddingHorizontal: 48, fontSize: 10, fontFamily: "Helvetica", color: "#1C1C1E", lineHeight: 1.45 },
  // its own line height: the page's (for 10 pt text) made it overlap "Tax Department"
  brand: { fontSize: 18, fontFamily: "Helvetica-Bold", lineHeight: 1.2, marginBottom: 2 },
  muted: { color: "#6E6E73" },
  h1: { fontSize: 14, fontFamily: "Helvetica-Bold", marginTop: 18, marginBottom: 6 },
  h2: { fontSize: 11, fontFamily: "Helvetica-Bold", marginTop: 14, marginBottom: 4 },
  row: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: "#ECECE8", paddingVertical: 5 },
  cellDesc: { flex: 1 },
  cellNum: { width: 80, textAlign: "right" },
  total: { flexDirection: "row", paddingVertical: 4 },
  bullet: { flexDirection: "row", marginBottom: 2 },
  footer: { position: "absolute", bottom: 24, left: 48, right: 48, flexDirection: "row", justifyContent: "space-between", fontSize: 8, color: "#A1A1A6" },
});

export function ProposalPdf({ p, issuedOn }: { p: FullProposal; issuedOn: string }) {
  const fye = p.client.financial_year_end_month && p.client.financial_year_end_day ? `${p.client.financial_year_end_day} ${MONTHS[p.client.financial_year_end_month - 1]}` : null;
  return (
    <Document title={`Proposal ${p.ref_no}`} author={p.company.name}>
      <Page size="A4" style={s.page}>
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
          <View>
            <Text style={s.brand}>{p.company.name}</Text>
            <Text style={s.muted}>Tax Department</Text>
            {p.company.address ? <Text style={s.muted}>{p.company.address}</Text> : null}
          </View>
          <View style={{ alignItems: "flex-end" }}>
            <Text style={{ fontFamily: "Helvetica-Bold" }}>Proposal {p.ref_no}</Text>
            <Text style={s.muted}>Date: {issuedOn}</Text>
            {p.valid_until ? <Text style={s.muted}>Valid until: {fmtDate(p.valid_until)}</Text> : null}
          </View>
        </View>

        <Text style={s.h1}>Prepared for {p.client.legal_name}</Text>
        {p.client.address ? <Text style={s.muted}>{p.client.address}</Text> : null}
        {p.client.ct_trn || p.client.vat_trn ? (
          <Text style={s.muted}>{[p.client.ct_trn ? `CT TRN ${p.client.ct_trn}` : null, p.client.vat_trn ? `VAT TRN ${p.client.vat_trn}` : null].filter(Boolean).join(" · ")}</Text>
        ) : null}
        {fye ? <Text style={s.muted}>Financial year end: {fye}</Text> : null}

        <Text style={{ marginTop: 12 }}>{p.wording.intro}</Text>

        <Text style={s.h1}>Services and fees</Text>
        <View style={[s.row, { borderBottomColor: "#1C1C1E" }]}>
          <Text style={[s.cellDesc, { fontFamily: "Helvetica-Bold" }]}>Service</Text>
          <Text style={[s.cellNum, { fontFamily: "Helvetica-Bold" }]}>Qty</Text>
          <Text style={[s.cellNum, { fontFamily: "Helvetica-Bold" }]}>Fee</Text>
          <Text style={[s.cellNum, { fontFamily: "Helvetica-Bold" }]}>Amount</Text>
        </View>
        {p.lines.map((l) => (
          <View key={l.id} style={s.row} wrap={false}>
            <Text style={s.cellDesc}>{l.description}</Text>
            <Text style={s.cellNum}>{l.quantity}</Text>
            <Text style={s.cellNum}>{formatAed(l.unit_fee_fils)}</Text>
            <Text style={s.cellNum}>{formatAed(l.line_total_fils)}</Text>
          </View>
        ))}
        <View style={[s.total, { marginTop: 6 }]}><Text style={s.cellDesc}>Fees before VAT</Text><Text style={s.cellNum}>{formatAed(p.subtotal_fils)}</Text></View>
        <View style={s.total}><Text style={s.cellDesc}>VAT {formatBasisPoints(p.vat_rate_bp)}</Text><Text style={s.cellNum}>{formatAed(p.vat_fils)}</Text></View>
        <View style={[s.total, { borderTopWidth: 1, borderTopColor: "#1C1C1E" }]}>
          <Text style={[s.cellDesc, { fontFamily: "Helvetica-Bold" }]}>Total (AED)</Text>
          <Text style={[s.cellNum, { fontFamily: "Helvetica-Bold" }]}>{formatAed(p.total_fils)}</Text>
        </View>

        <Text style={s.h1}>Scope of work</Text>
        {p.lines.map((l) => (
          <View key={l.id} wrap={false}>
            <Text style={s.h2}>{l.service.name}</Text>
            <Text>{p.wording.scope[l.service.code] ?? ""}</Text>
          </View>
        ))}

        <Text style={s.h1}>Documents we will need</Text>
        {p.lines.map((l) =>
          (p.checklists[l.service_id] ?? []).length ? (
            <View key={l.id}>
              <Text style={s.h2}>{l.service.name}</Text>
              {(p.checklists[l.service_id] ?? []).map((item) => (
                <View key={item} style={s.bullet}><Text style={{ width: 10 }}>•</Text><Text style={{ flex: 1 }}>{item}</Text></View>
              ))}
            </View>
          ) : null,
        )}

        <Text style={s.h1}>Assumptions</Text>
        <Text>{p.wording.assumptions}</Text>
        <Text style={s.h1}>Exclusions</Text>
        <Text>{p.wording.exclusions}</Text>
        <Text style={s.h1}>Payment terms: {PAYMENT_TERM_LABELS[p.payment_term]}</Text>
        <Text>{p.wording.payment_terms}</Text>
        <Text style={{ marginTop: 16 }}>{p.wording.closing}</Text>

        <View style={s.footer} fixed>
          <Text>{p.company.name} · Proposal {p.ref_no}</Text>
          <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}

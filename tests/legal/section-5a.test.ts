/**
 * Phase 10 legal check, part 1: the database holds exactly the numbers in
 * section 5A (written out by hand in section-5a.ts), and the rules that have no
 * other test are proven here. `npm run legal:check` prints the full table.
 */
import { renderToBuffer } from "@react-pdf/renderer";
import { createElement } from "react";
import { beforeAll, describe, expect, it } from "vitest";
import type { FullInvoice } from "@/lib/data/invoices";
import { buildDashboard, type DashboardInput } from "@/lib/dashboard/model";
import { invoiceDocument } from "@/lib/pdf/invoice-doc";
import { TaxInvoicePdf } from "@/lib/pdf/TaxInvoicePdf";
import { computeCorporateTax } from "@/lib/tax-rules/ct";
import { isoDate, UAE_WEEKEND } from "@/lib/tax-rules/dates";
import { computeLegalDeadline, type DeadlineRuleType } from "@/lib/tax-rules/deadlines";
import { penaltyAtRisk } from "@/lib/tax-rules/penalties";
import type { TaxRule } from "@/lib/tax-rules/rules";
import { createTestDb } from "../db/harness";
import { seededRules } from "../fixtures-rules";
import { CALCULATOR_ONLY, EARLIER_VERSIONS } from "./calculator-rules";
import { NAMED_REFERENCES, SECTION_5A, TAX_TEAM_REFERENCES, VAT_PENALTIES_CD_129 } from "./section-5a";

let rules: TaxRule[];
type RawRule = { key: string; name: string; value: string; unit: string; effective_from: string; effective_to: string | null; legal_reference: string; source_url: string | null; reference_status: string; confirmed_by_tax_team: boolean };
/** the versions in use (archived ones are kept in the table but never used) */
let raw: RawRule[];
let archived: RawRule[];
let bucket: { public: boolean } | undefined;
let signedSeconds: unknown;
let ct11: { tax_rule_key: string | null; description: string } | undefined;

beforeAll(async () => {
  rules = await seededRules();
  const db = await createTestDb();
  const cols = "key, name, value, unit, effective_from::text, effective_to::text, legal_reference, source_url, reference_status, confirmed_by_tax_team";
  raw = (await db.query<RawRule>(`select ${cols} from public.tax_rules where archived_at is null order by key`)).rows;
  archived = (await db.query<RawRule>(`select ${cols} from public.tax_rules where archived_at is not null order by key`)).rows;
  bucket = (await db.query<{ public: boolean }>(`select public from storage.buckets where id = 'client-documents'`)).rows[0];
  signedSeconds = (await db.query<{ value: unknown }>(`select value from public.settings where key = 'signed_url_seconds'`)).rows[0]?.value;
  ct11 = (await db.query<{ tax_rule_key: string | null; description: string }>(`select d.tax_rule_key, d.description from public.deadline_rules d join public.services s on s.id = d.service_id where s.code = 'CT-1.1'`)).rows[0];
  await db.close();
}, 120_000);

describe("section 5A rules are stored exactly", () => {
  for (const r of SECTION_5A) {
    it(r.key, () => {
      // the version from section 5A (an earlier version may exist: see EARLIER_VERSIONS)
      const rows = raw.filter((x) => x.key === r.key && x.effective_from === r.from);
      expect(rows, `${r.key} should be stored once`).toHaveLength(1);
      expect(rows[0]).toMatchObject({ value: r.value, unit: r.unit, effective_from: r.from, effective_to: null });
      expect(rows[0]?.legal_reference.length).toBeGreaterThan(5);
      expect(rows[0]?.source_url).toMatch(/^https:\/\//);
    });
  }
});

describe("the calculator's own numbers (approved 26 Nov 2026, not in section 5A)", () => {
  for (const r of CALCULATOR_ONLY) {
    it(`${r.key} (${r.setting})`, () => {
      const rows = raw.filter((x) => x.key === r.key);
      expect(rows, `${r.key} should be stored once`).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        value: r.value,
        unit: r.unit,
        effective_from: r.from,
        effective_to: r.to,
        legal_reference: r.legalReference,
        reference_status: r.referenceStatus,
        confirmed_by_tax_team: false,
      });
      expect(rows[0]?.source_url).toMatch(/^https:\/\//);
    });
  }
});

describe("earlier versions (the user's decisions of 27 and 28 Nov 2026)", () => {
  for (const r of EARLIER_VERSIONS) {
    it(`${r.key} from ${r.from} to ${r.to}`, () => {
      const rows = raw.filter((x) => x.key === r.key && x.effective_from === r.from);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ value: r.value, unit: r.unit, effective_to: r.to, legal_reference: r.legalReference, reference_status: r.referenceStatus, confirmed_by_tax_team: false });
    });
  }

  it("each VAT rule from before 2026 has the same figure as today's version", () => {
    for (const r of EARLIER_VERSIONS.filter((e) => e.key.startsWith("vat.") && e.to === "2025-12-31")) {
      const today = raw.find((x) => x.key === r.key && x.effective_from === "2026-01-01");
      expect(today?.value, r.key).toBe(r.value);
    }
  });

  it("the 5-year excess input tax limit and the reverse-charge change are new from 2026: no earlier version", () => {
    for (const key of ["vat.excess_input_tax.expiry_years", "vat.reverse_charge.self_invoicing_required"]) {
      expect(raw.filter((x) => x.key === key).map((x) => x.effective_from), key).toEqual(["2026-01-01"]);
    }
  });

  it("the 3 VAT penalty rows from 1 Jan 2026 are kept (archived, not deleted) and the same figures apply from 14 Apr 2026", () => {
    // nothing else is archived
    expect(archived.map((x) => `${x.key}@${x.effective_from}`).sort()).toEqual(VAT_PENALTIES_CD_129.map((k) => `${k}@2026-01-01`).sort());
    for (const old of archived) {
      const now = raw.find((x) => x.key === old.key && x.effective_from === "2026-04-14");
      expect(now, old.key).toMatchObject({ value: old.value, unit: old.unit, effective_to: null });
    }
  });
});

describe("VAT penalties from 14 Apr 2026 cite Cabinet Decision No. 129 of 2025", () => {
  for (const key of VAT_PENALTIES_CD_129) {
    it(key, () => {
      const versions = raw.filter((x) => x.key === key).map((x) => [x.effective_from, x.effective_to, x.legal_reference, x.reference_status]);
      // the wording since the tax team's answers (8 Dec 2026)
      const now = TAX_TEAM_REFERENCES.find((r) => r.key === key && r.from === "2026-04-14");
      expect(now?.legalReference).toContain("as amended by Cabinet Decision No. 129 of 2025");
      expect(versions).toContainEqual(["2026-04-14", null, now?.legalReference, now?.referenceStatus]);
      // the version before it ends the day before, citing Cabinet Decision No. 49 of 2021, to be checked
      expect(versions).toContainEqual(["2021-06-28", "2026-04-13", "Cabinet Decision No. 49 of 2021 (amending Cabinet Decision No. 40 of 2017)", "check_reference"]);
    });
  }
});

describe("legal references named on 28 Nov 2026 (check reference)", () => {
  for (const r of NAMED_REFERENCES) {
    it(r.key, () => {
      const rows = raw.filter((x) => x.key === r.key);
      expect(rows.length).toBeGreaterThan(0);
      for (const row of rows) expect(row).toMatchObject({ legal_reference: r.legalReference, reference_status: "check_reference", confirmed_by_tax_team: false });
    });
  }
});

describe("legal references from the tax team (8 Dec 2026)", () => {
  for (const r of TAX_TEAM_REFERENCES) {
    it(`${r.key} from ${r.from}`, () => {
      const rows = raw.filter((x) => x.key === r.key && x.effective_from === r.from);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ legal_reference: r.legalReference, reference_status: r.referenceStatus, confirmed_by_tax_team: false });
      if (r.name) expect(rows[0]?.name).toBe(r.name);
    });
  }

  it("no rule is left without a legal reference: the tax team gave the waiver period's", () => {
    expect(raw.filter((x) => x.reference_status === "source_missing").map((x) => x.key)).toEqual([]);
    expect(raw.find((x) => x.key === "ct.penalty.late_registration_waiver.months")?.legal_reference).toBe("FTA Public Clarification CTP006 – Late Registration Penalty Waiver");
  });

  it("the rows the tax team marked as repeated are kept: each VAT rule still has its version before 2026", () => {
    const before2026 = EARLIER_VERSIONS.filter((e) => e.key.startsWith("vat.") && e.to !== null && e.to <= "2026-04-13");
    expect(before2026).toHaveLength(13);
    for (const e of before2026) expect(raw.some((x) => x.key === e.key && x.effective_from === e.from), `${e.key} from ${e.from}`).toBe(true);
  });

  it("nothing is confirmed by the import: the Head of department confirms rules in the app", () => {
    expect(raw.filter((x) => x.confirmed_by_tax_team)).toEqual([]);
  });
});

describe("section 5A rules are complete", () => {
  it("no rule is missing and none is invented (section 5A plus the calculator's approved numbers)", () => {
    const stored = [...new Set(raw.map((x) => x.key))].sort();
    expect(stored).toEqual([...new Set([...SECTION_5A, ...CALCULATOR_ONLY, ...EARLIER_VERSIONS].map((r) => r.key))].sort());
  });

  it("no version is invented either", () => {
    const listed = [...SECTION_5A.map((r) => `${r.key}@${r.from}`), ...CALCULATOR_ONLY.map((r) => `${r.key}@${r.from}`), ...EARLIER_VERSIONS.map((r) => `${r.key}@${r.from}`)].sort();
    expect(raw.map((x) => `${x.key}@${x.effective_from}`).sort()).toEqual(listed);
  });

  it("every section 5A rule is stated, except the references still to be checked", () => {
    const fiveA = new Set(SECTION_5A.map((r) => r.key));
    const named = new Set(NAMED_REFERENCES.map((r) => r.key));
    const flagged = new Set(
      [...EARLIER_VERSIONS, ...TAX_TEAM_REFERENCES].filter((r) => r.referenceStatus !== "stated").map((r) => `${r.key}@${r.from}`),
    );
    expect(raw.filter((x) => fiveA.has(x.key) && !named.has(x.key) && !flagged.has(`${x.key}@${x.effective_from}`) && x.reference_status !== "stated").map((x) => x.key)).toEqual([]);
  });
});

const noHolidays = { calendar: { holidays: new Set<string>(), weekend: UAE_WEEKEND } };
function due(ruleType: DeadlineRuleType, taxRuleKey: string, at: { periodEnd?: string; eventDate?: string }) {
  return computeLegalDeadline(
    { ruleType, taxRuleKey, periodEnd: at.periodEnd ? isoDate(at.periodEnd) : null, eventDate: at.eventDate ? isoDate(at.eventDate) : null },
    rules,
    noHolidays,
  );
}

describe("section 5A deadlines", () => {
  it("ct.registration.resident_company.months_after_incorporation: incorporated 15 Jan 2026 → 15 Apr 2026", () => {
    expect(due("months_after_event", "ct.registration.resident_company.months_after_incorporation", { eventDate: "2026-01-15" })).toMatchObject({ kind: "date", date: "2026-04-15" });
  });
  it("ct.deregistration.months_after_cessation: ceased 31 May 2026 → 31 Aug 2026", () => {
    expect(due("months_after_event", "ct.deregistration.months_after_cessation", { eventDate: "2026-05-31" })).toMatchObject({ kind: "date", date: "2026-08-31" });
  });
  it("vat.registration.days_to_apply: threshold passed 10 Mar 2026 → 9 Apr 2026", () => {
    expect(due("days_after_event", "vat.registration.days_to_apply", { eventDate: "2026-03-10" })).toMatchObject({ kind: "date", date: "2026-04-09" });
  });
  it("vat.return.days_after_period_end: quarter ending 31 Mar 2026 → 28 Apr 2026", () => {
    expect(due("days_after_period_end", "vat.return.days_after_period_end", { periodEnd: "2026-03-31" })).toMatchObject({ kind: "date", date: "2026-04-28" });
  });
  it("vat.deregistration.business_days_after_event: event Fri 20 Nov 2026 → Fri 18 Dec 2026", () => {
    expect(due("business_days_after_event", "vat.deregistration.business_days_after_event", { eventDate: "2026-11-20" })).toMatchObject({ kind: "date", date: "2026-12-18" });
  });
  it("proc.reconsideration.business_days: decision Tue 1 Dec 2026 → Tue 26 Jan 2027 (no holidays loaded)", () => {
    expect(due("business_days_after_event", "proc.reconsideration.business_days", { eventDate: "2026-12-01" })).toMatchObject({ kind: "date", date: "2027-01-26" });
  });
});

const sbrInput = (periodStart: string, periodEnd: string, mne: number | null) => ({
  periodStart: isoDate(periodStart),
  periodEnd: isoDate(periodEnd),
  lines: [{ label: "Sales", amountFils: 100_000_000, category: "revenue" as const }],
  elections: { sbr: true },
  earlierPeriodsWithinSbrLimit: true,
  isQfzp: false,
  mneGroupRevenueFils: mne,
  lossesBroughtForwardFils: 0,
});

describe("section 5A behaviour", () => {
  it("other CT registration cases ask for the deadline to be entered by hand (never guessed)", () => {
    expect(ct11?.tax_rule_key).toBe("ct.registration.resident_company.months_after_incorporation");
    expect(ct11?.description).toMatch(/Other registration cases need the deadline entered manually/);
    expect(computeLegalDeadline({ ruleType: "manual", taxRuleKey: null, periodEnd: null, eventDate: null }, rules, noHolidays).kind).toBe("manual");
  });

  it("SBR: a period starting 1 June 2023 can use it; one starting 31 May 2023 can't", () => {
    const ok = computeCorporateTax(sbrInput("2023-06-01", "2024-05-31", null), rules);
    const early = computeCorporateTax(sbrInput("2023-05-31", "2024-05-30", null), rules);
    expect(ok.ok && ok.sbr.applied).toBe(true);
    expect(early.ok && early.sbr.applied).toBe(false);
    expect(early.ok && early.sbr.reasons).toContain("The tax period started before Small Business Relief was available.");
  });

  it("SBR: group revenue of exactly AED 3.15 billion rules it out; one fils less doesn't", () => {
    const at = computeCorporateTax(sbrInput("2025-01-01", "2025-12-31", 315_000_000_000), rules);
    const below = computeCorporateTax(sbrInput("2025-01-01", "2025-12-31", 314_999_999_999), rules);
    expect(at.ok && at.sbr.applied).toBe(false);
    expect(below.ok && below.sbr.applied).toBe(true);
  });

  it("penalty at risk: late VAT registration AED 10,000", () => {
    expect(penaltyAtRisk("VAT-2.1", isoDate("2026-12-01"), rules)).toMatchObject({ kind: "amount", fils: 1_000_000, text: "AED 10,000 if late" });
  });

  it("earlier versions are used for earlier dates: late VAT registration AED 20,000 to 27 Jun 2021, then AED 10,000", () => {
    expect(penaltyAtRisk("VAT-2.1", isoDate("2018-01-01"), rules)).toMatchObject({ fils: 2_000_000, text: "AED 20,000 if late" });
    expect(penaltyAtRisk("VAT-2.1", isoDate("2021-06-27"), rules)).toMatchObject({ fils: 2_000_000 });
    expect(penaltyAtRisk("VAT-2.1", isoDate("2021-06-28"), rules)).toMatchObject({ fils: 1_000_000 });
    expect(penaltyAtRisk("VAT-2.1", isoDate("2026-04-13"), rules)).toMatchObject({ fils: 1_000_000 });
    expect(penaltyAtRisk("VAT-2.1", isoDate("2026-04-14"), rules)).toMatchObject({ fils: 1_000_000 });
    expect(penaltyAtRisk("VAT-2.1", isoDate("2017-12-31"), rules).kind).toBe("unknown"); // before VAT started
  });

  it("earlier versions are used for earlier dates: late VAT deregistration AED 1,000 a month, up to AED 10,000, from 28 Jun 2021", () => {
    const text = "AED 1,000 per month if late, up to AED 10,000";
    expect(penaltyAtRisk("VAT-2.2", isoDate("2021-06-28"), rules)).toMatchObject({ kind: "amount", fils: 100_000, text });
    expect(penaltyAtRisk("VAT-2.2", isoDate("2026-04-13"), rules)).toMatchObject({ kind: "amount", fils: 100_000, text });
    expect(penaltyAtRisk("VAT-2.2", isoDate("2026-04-14"), rules)).toMatchObject({ kind: "amount", fils: 100_000, text });
    expect(penaltyAtRisk("VAT-2.2", isoDate("2021-06-27"), rules).kind).toBe("unknown"); // no figure was given before 28 Jun 2021
  });

  it("earlier versions are used for earlier dates: a VAT quarter ending 31 Mar 2025 is due 28 Apr 2025", () => {
    expect(due("days_after_period_end", "vat.return.days_after_period_end", { periodEnd: "2025-03-31" })).toMatchObject({ kind: "date", date: "2025-04-28" });
  });

  it("penalty at risk: a late tax record update AED 1,000 (more if repeated)", () => {
    expect(penaltyAtRisk("CT-1.3", isoDate("2026-12-01"), rules)).toMatchObject({ kind: "amount", fils: 100_000, text: "AED 1,000 if late (more if repeated)" });
  });

  it("every rule has a legal reference and a source link (unless flagged 'source missing')", () => {
    const missing = new Set(CALCULATOR_ONLY.filter((r) => r.referenceStatus === "source_missing").map((r) => r.key));
    for (const r of rules) {
      if (missing.has(r.key)) expect(r.legalReference, r.key).toBe("");
      else expect(r.legalReference, r.key).toBeTruthy();
      expect(r.sourceUrl, r.key).toMatch(/^https:\/\//);
    }
  });

  it("warns the Admin from 1 December if next year's public holidays are missing", () => {
    const input = (today: string, entered: boolean, isAdmin = true): DashboardInput => ({
      ctx: { today: isoDate(today), dueSoonDays: 14, noUpdateDays: 14, month: today.slice(0, 7) },
      tasks: [], clients: [], proposals: [], invoices: [], engagements: [], rules,
      settings: { clientSilentDays: 14, expiryWarningDays: 30, thresholdWarningPercent: 90, proposalNoReplyDays: 14, invoiceToRaiseAlertDays: 10, holidaysReminderMonthDay: "12-01" },
      nextYearHolidaysEntered: entered, isAdmin, scopeQuery: "",
    });
    const warned = (i: DashboardInput) => buildDashboard(i).slip.some((s) => s.kind === "holidays");
    expect(warned(input("2026-11-30", false))).toBe(false);
    expect(warned(input("2026-12-01", false))).toBe(true);
    expect(warned(input("2026-12-01", true))).toBe(false);
    expect(warned(input("2026-12-01", false, false))).toBe(false); // only the Admin loads holidays
  });

  it("a tax invoice carries every field the law requires", async () => {
    // only the fields invoiceDocument reads; the rest of the database row isn't needed here
    const inv = {
      invoice_no: "FA-INV-2026-0007", issued_at: "2026-11-20", date_of_supply: "2026-11-15", due_at: "2026-12-20",
      company: { name: "FinApt Group", address: "Dubai, UAE", trn: "100000000000003" },
      client: { legal_name: "Al Noor Trading LLC", address: "Deira, Dubai", vat_trn: "100400000000001" },
      description: "VAT return Q3 2026", amount_fils: 150_000, vat_rate_bp: 500, vat_fils: 7_500, total_fils: 157_500,
    } as unknown as FullInvoice;
    const doc = invoiceDocument(inv);
    expect(doc).toMatchObject({
      kind: "invoice", number: "FA-INV-2026-0007", issuedOn: "20 Nov 2026", dateOfSupply: "15 Nov 2026",
      supplier: { name: "FinApt Group", address: "Dubai, UAE", trn: "100000000000003" },
      customer: { name: "Al Noor Trading LLC", address: "Deira, Dubai", trn: "100400000000001" },
      description: "VAT return Q3 2026", amountFils: 150_000, vatRateBp: 500, vatFils: 7_500, totalFils: 157_500,
    });
    if (!doc) throw new Error("no document");
    const pdf = await renderToBuffer(createElement(TaxInvoicePdf, { doc }) as Parameters<typeof renderToBuffer>[0]);
    expect(pdf.subarray(0, 4).toString()).toBe("%PDF");
    expect(invoiceDocument({ ...inv, invoice_no: null } as unknown as FullInvoice)).toBeNull(); // no number, no tax invoice

    // an issued invoice is never edited: it prints the details kept when it was issued,
    // even after FinApt's address or the client record changes
    const kept = {
      ...inv,
      supplier_name: "FinApt Group", supplier_address: "Dubai, UAE", supplier_trn: "100000000000003",
      customer_name: "Al Noor Trading LLC", customer_address: "Deira, Dubai", customer_trn: "100400000000001",
      company: { name: "FinApt Group", address: "New office, Abu Dhabi", trn: "100000000000003" },
      client: { legal_name: "Al Noor Trading LLC", address: "Moved to JLT", vat_trn: null },
    } as unknown as FullInvoice;
    expect(invoiceDocument(kept)).toMatchObject({
      supplier: { name: "FinApt Group", address: "Dubai, UAE", trn: "100000000000003" },
      customer: { name: "Al Noor Trading LLC", address: "Deira, Dubai", trn: "100400000000001" },
    });
  }, 30_000);

  it("documents are kept in a private bucket and links expire after 10 minutes", () => {
    expect(bucket).toEqual({ public: false });
    expect(signedSeconds).toBe(600);
  });
});

import { describe, expect, it } from "vitest";
import { canEditInvoice, manualInvoice } from "@/lib/payments/manual";
import { isoDate } from "@/lib/tax-rules/dates";

const CLIENT = "7b0c1f7e-6d4e-4b4e-9a57-0d8f3a1c2b11";
const form = { client_id: CLIENT, task_id: "", description: "VAT advice, October 2026", amount: "3,333.33", date_of_supply: "2026-12-09", raise_from: "2026-12-10" };

describe("an invoice made by hand", () => {
  it("works out the VAT once on the amount, in whole fils, at the rate it is given", () => {
    expect(manualInvoice(form, 500, isoDate("2026-12-10"))).toEqual({
      row: {
        client_id: CLIENT,
        task_id: null,
        description: "VAT advice, October 2026",
        trigger_event: "manual",
        date_of_supply: "2026-12-09",
        raise_from: "2026-12-10",
        vat_rate_bp: 500,
        amount_fils: 333_333,
        vat_fils: 16_667, // 16,666.65 rounded half-up
        total_fils: 350_000,
      },
    });
  });

  it("says what is missing, field by field", () => {
    const r = manualInvoice({ client_id: "", description: "", amount: "0", date_of_supply: "2026-13-40", raise_from: "" }, 500, isoDate("2026-12-10"));
    expect("errors" in r && Object.keys(r.errors).sort()).toEqual(["amount", "client_id", "date_of_supply", "description", "raise_from"]);
  });

  it("refuses a date of supply in the future and an amount that isn't money", () => {
    expect(manualInvoice({ ...form, date_of_supply: "2026-12-11" }, 500, isoDate("2026-12-10"))).toMatchObject({ errors: { date_of_supply: expect.stringContaining("future") } });
    expect(manualInvoice({ ...form, amount: "about 500" }, 500, isoDate("2026-12-10"))).toMatchObject({ errors: { amount: expect.stringContaining("AED") } });
    expect(manualInvoice({ ...form, amount: "-500" }, 500, isoDate("2026-12-10"))).toMatchObject({ errors: { amount: expect.any(String) } });
  });

  it("can be changed only until it is raised; a proposal's invoice follows its proposal", () => {
    const mine = { status: "to_raise", trigger_event: "manual", proposal_id: null, issued_at: null };
    expect(canEditInvoice(mine)).toBe(true);
    expect(canEditInvoice({ ...mine, status: "raised", issued_at: "2026-12-10" })).toBe(false);
    expect(canEditInvoice({ ...mine, status: "no_charge" })).toBe(false);
    expect(canEditInvoice({ ...mine, trigger_event: "acceptance", proposal_id: CLIENT })).toBe(false);
  });
});

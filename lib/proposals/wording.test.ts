import { describe, expect, it } from "vitest";
import { applyOverrides, defaultWording } from "./wording";

const services = [
  { code: "CT-1.4", name: "Corporate Tax Return", scope_text: "Prepare and file the CT return.", assumptions_text: null, exclusions_text: "Audit work.", checklist: [] },
  { code: "VAT-2.4", name: "VAT Return", scope_text: null, assumptions_text: null, exclusions_text: null, checklist: [] },
];

describe("proposal wording", () => {
  it("fills itself from the service settings, with a fallback when a text isn't set yet", () => {
    const w = defaultWording("Al Noor Trading LLC", "split_50_50", services);
    expect(w.intro).toContain("Al Noor Trading LLC");
    expect(w.scope["CT-1.4"]).toBe("Prepare and file the CT return.");
    expect(w.scope["VAT-2.4"]).toBe("VAT Return, as described in this proposal.");
    expect(w.exclusions).toBe("Audit work.");
    expect(w.payment_terms).toMatch(/50% .* 50% when the draft/);
  });
  it("keeps staff edits, ignores empty or odd ones", () => {
    const w = applyOverrides(defaultWording("X", "advance_100", services), { intro: "Hello!", closing: "  ", scope: { "VAT-2.4": "Quarterly VAT returns.", bad: 1 }, junk: 5 });
    expect(w.intro).toBe("Hello!");
    expect(w.closing).toMatch(/To accept this proposal/);
    expect(w.scope["VAT-2.4"]).toBe("Quarterly VAT returns.");
    expect(w.scope.bad).toBeUndefined();
  });
});

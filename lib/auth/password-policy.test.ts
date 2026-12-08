import { describe, expect, it } from "vitest";
import { newPasswordSchema, passwordProblems } from "./password-policy";

describe("password policy", () => {
  it("accepts a strong password", () => {
    expect(passwordProblems("Blue-Harbour-2026!")).toEqual([]);
  });
  it("lists everything missing from a weak password", () => {
    expect(passwordProblems("short")).toEqual([
      "Use at least 12 characters.",
      "Add an uppercase letter.",
      "Add a number.",
      "Add a symbol, such as ! or #.",
    ]);
  });
  it("refuses the person's own email name", () => {
    expect(passwordProblems("Priya.Nair-2026!", "priya.nair@finapt.test")).toContain(
      "Don't use your email name in your password.",
    );
  });
  it("checks that both passwords match", () => {
    const result = newPasswordSchema.safeParse({ password: "Blue-Harbour-2026!", confirm: "Blue-Harbour-2027!" });
    expect(result.success).toBe(false);
  });
});

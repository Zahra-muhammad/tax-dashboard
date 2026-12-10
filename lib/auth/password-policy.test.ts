import { describe, expect, it } from "vitest";
import { newPasswordSchema, passwordProblems } from "./password-policy";

describe("password policy", () => {
  it("accepts any password of 8 characters or more: no capitals, numbers or symbols needed", () => {
    expect(passwordProblems("Blue-Harbour-2026!")).toEqual([]);
    expect(passwordProblems("blueharbour")).toEqual([]);
    expect(passwordProblems("12345678")).toEqual([]);
    expect(passwordProblems("with spaces too")).toEqual([]);
  });
  it("refuses a password shorter than 8 characters", () => {
    expect(passwordProblems("short")).toEqual(["Use at least 8 characters."]);
    expect(passwordProblems("")).toEqual(["Use at least 8 characters."]);
  });
  it("refuses one longer than 128 characters", () => {
    expect(passwordProblems("x".repeat(129))).toEqual(["Use at most 128 characters."]);
  });
  it("checks that both passwords match", () => {
    const result = newPasswordSchema.safeParse({ password: "Blue-Harbour-2026!", confirm: "Blue-Harbour-2027!" });
    expect(result.success).toBe(false);
  });
});

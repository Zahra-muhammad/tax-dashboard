import { describe, expect, it } from "vitest";
import { maskEmiratesId, maskPassport } from "./mask";

describe("masking identity numbers", () => {
  it("masks an Emirates ID as 784-****-****-NN", () => {
    expect(maskEmiratesId("784-1990-1234567-1")).toBe("784-****-****-71");
    expect(maskEmiratesId("784199012345612")).toBe("784-****-****-12");
  });
  it("masks a passport number to its last 3 characters", () => {
    expect(maskPassport("N1234567")).toBe("******567");
  });
  it("never shows a short value", () => {
    expect(maskEmiratesId("784")).toBe("****");
    expect(maskPassport("12")).toBe("****");
  });
  it("keeps empty values empty", () => {
    expect(maskEmiratesId(null)).toBeNull();
    expect(maskPassport(undefined)).toBeNull();
  });
});

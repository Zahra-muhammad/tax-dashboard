import { describe, expect, it } from "vitest";
import { parseSettingInput, settingInputValue } from "@/lib/settings-schema";

describe("parseSettingInput", () => {
  it("parses each kind of setting", () => {
    expect(parseSettingInput("shift_deadline_on_holiday", "false")).toBe(false);
    expect(parseSettingInput("due_soon_days", "14")).toBe(14);
    expect(parseSettingInput("client_missing_docs_reminder_days", "3, 7 14")).toEqual([14, 7, 3]);
    expect(parseSettingInput("min_fee_for_approval_fils", "1,000")).toBe(100_000);
    expect(parseSettingInput("weekend_days", "sat, sun")).toEqual(["SAT", "SUN"]);
    expect(parseSettingInput("holidays_reminder_month_day", "12-01")).toBe("12-01");
    expect(parseSettingInput("company_trn", "")).toBeNull();
  });
  it("refuses bad values and unknown settings", () => {
    expect(() => parseSettingInput("due_soon_days", "-1")).toThrow();
    expect(() => parseSettingInput("due_soon_days", "abc")).toThrow();
    expect(() => parseSettingInput("weekend_days", "SAT, FUNDAY")).toThrow();
    expect(() => parseSettingInput("holidays_reminder_month_day", "13-01")).toThrow();
    expect(() => parseSettingInput("demo_loaded", "true")).toThrow(/can't be changed here/);
  });
  it("shows stored values back in the form", () => {
    expect(settingInputValue("min_fee_for_approval_fils", 100_000)).toBe("1000");
    expect(settingInputValue("staff_deadline_reminder_days", [14, 7, 1])).toBe("14, 7, 1");
    expect(settingInputValue("company_trn", null)).toBe("");
  });
});

import { describe, expect, it } from "vitest";
import { fmtDate, fmtDateTime } from "../../lib/format";

describe("dates read the same everywhere", () => {
  it("writes September as 'Sep', never the browser's 'Sept'", () => {
    expect(fmtDate("2026-09-30")).toBe("30 Sep 2026");
    expect(fmtDateTime("2026-09-24T05:00:00Z")).toBe("24 Sep 2026, 09:00");
  });
  it("shows Dubai time, including across midnight", () => {
    expect(fmtDateTime("2026-11-26T21:30:00Z")).toBe("27 Nov 2026, 01:30");
  });
  it("shows a dash for nothing or nonsense", () => {
    expect(fmtDateTime(null)).toBe("—");
    expect(fmtDateTime("not a date")).toBe("—");
  });
});

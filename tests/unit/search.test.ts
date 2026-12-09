import { describe, expect, it } from "vitest";
import { buildNav } from "@/lib/auth/permissions";
import { searchPages } from "@/lib/search/pages";
import { likePattern, matchPages, parseDateQuery } from "@/lib/search/query";
import { isoDate } from "@/lib/tax-rules/dates";

const today = isoDate("2026-12-09");

describe("search: what was typed", () => {
  it("turns text into a safe 'contains' pattern", () => {
    expect(likePattern("Lumen")).toBe("%Lumen%");
    expect(likePattern("  Al   Noor  ")).toBe("%Al Noor%");
    // characters that would change a PostgREST filter or a LIKE pattern become spaces
    expect(likePattern("a,b(c)d%e_f*g\"h\\i")).toBe("%a b c d e f g h i%");
    expect(likePattern("x),id.eq.(1")).toBe("%x id.eq. 1%");
    expect(likePattern("a")).toBeNull();
    expect(likePattern("%%")).toBeNull();
  });

  it("reads dates the UAE way (day before month)", () => {
    expect(parseDateQuery("today", today)).toEqual({ kind: "day", date: "2026-12-09" });
    expect(parseDateQuery("tomorrow", today)).toEqual({ kind: "day", date: "2026-12-10" });
    expect(parseDateQuery("yesterday", today)).toEqual({ kind: "day", date: "2026-12-08" });
    expect(parseDateQuery("2027-01-31", today)).toEqual({ kind: "day", date: "2027-01-31" });
    expect(parseDateQuery("16/12", today)).toEqual({ kind: "day", date: "2026-12-16" });
    expect(parseDateQuery("1/2/2027", today)).toEqual({ kind: "day", date: "2027-02-01" });
    expect(parseDateQuery("16-12-26", today)).toEqual({ kind: "day", date: "2026-12-16" });
    expect(parseDateQuery("16 Dec", today)).toEqual({ kind: "day", date: "2026-12-16" });
    expect(parseDateQuery("16th December 2025", today)).toEqual({ kind: "day", date: "2025-12-16" });
    expect(parseDateQuery("Dec 16", today)).toEqual({ kind: "day", date: "2026-12-16" });
    expect(parseDateQuery("sept 3", today)).toEqual({ kind: "day", date: "2026-09-03" });
  });

  it("reads a month", () => {
    expect(parseDateQuery("Dec", today)).toEqual({ kind: "month", month: "2026-12" });
    expect(parseDateQuery("march 2027", today)).toEqual({ kind: "month", month: "2027-03" });
    expect(parseDateQuery("3/2027", today)).toEqual({ kind: "month", month: "2027-03" });
  });

  it("is not fooled by things that aren't dates", () => {
    expect(parseDateQuery("30 Feb", today)).toBeNull();
    expect(parseDateQuery("13/13", today)).toBeNull();
    expect(parseDateQuery("Lumen", today)).toBeNull();
    // short words that only start like a month ("ma", "de") aren't months
    expect(parseDateQuery("ma", today)).toBeNull();
    expect(parseDateQuery("100234567890003", today)).toBeNull();
    expect(parseDateQuery("FA-INV-2026-0001", today)).toBeNull();
  });
});

describe("search: pages", () => {
  const pages = [
    { label: "Calendar", href: "/calendar", words: "dates deadlines" },
    { label: "Payments", href: "/payments", words: "invoices money" },
    { label: "Settings: Holidays", href: "/settings/holidays", words: "public holidays" },
  ];

  it("finds a page by its name first, then by its other words", () => {
    expect(matchPages(pages, "cal").map((p) => p.href)).toEqual(["/calendar"]);
    expect(matchPages(pages, "invoices").map((p) => p.href)).toEqual(["/payments"]);
    expect(matchPages(pages, "holi").map((p) => p.href)).toEqual(["/settings/holidays"]);
    expect(matchPages(pages, "   ")).toEqual([]);
  });

  it("lists only the pages a role may open", () => {
    const hrefs = (role: "admin" | "head" | "staff") => searchPages(buildNav(role, { emailLive: false, myOpenTasks: 0 }), role).map((p) => p.href);
    const admin = hrefs("admin");
    const head = hrefs("head");
    const staff = hrefs("staff");

    for (const list of [admin, head, staff]) {
      expect(list).toEqual(expect.arrayContaining(["/dashboard", "/clients", "/clients/new", "/tasks/new", "/services/vat", "/account"]));
    }
    expect(admin).toEqual(expect.arrayContaining(["/settings/users", "/settings/audit", "/clients/import", "/outbox", "/team"]));
    expect(head).toEqual(expect.arrayContaining(["/settings/rules", "/settings/approval", "/team"]));
    expect(head).not.toContain("/settings/users");
    expect(staff.filter((h) => h.startsWith("/settings") || h === "/team" || h === "/outbox" || h === "/clients/import")).toEqual([]);
  });
});

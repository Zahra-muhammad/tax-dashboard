import { describe, expect, it } from "vitest";
import { buildNav } from "../../lib/auth/permissions";
import { lastReminderDay } from "../../lib/dashboard/model";
import { parseNavCounts } from "../../lib/nav-counts";

describe("sidebar counts", () => {
  it("reads the database's sidebar_counts() result and maps the tax codes", () => {
    expect(parseNavCounts({ clients: 248, open_proposals: 5, open_by_tax: { CT: 64, VAT: 91, TP: 7, EINV: 11 } })).toEqual({
      clients: 248,
      openProposals: 5,
      openByTax: { ct: 64, vat: 91, tp: 7, einvoicing: 11 },
    });
  });

  it("shows no counts (instead of failing) when the data is missing or malformed", () => {
    expect(parseNavCounts(null)).toBeUndefined();
    expect(parseNavCounts({ clients: "lots" })).toBeUndefined();
  });

  it("puts the counts on Clients, Proposals and each service, but never on Pillar Two", () => {
    const nav = buildNav("staff", {
      emailLive: false,
      myOpenTasks: 12,
      counts: { clients: 248, openProposals: 5, openByTax: { ct: 64, vat: 91, tp: 7, einvoicing: 11, "pillar-two": 3 } },
    });
    const link = (label: string) => nav.find((i) => i.label === label);
    const clients = link("Clients");
    expect(clients?.kind === "link" && [clients.count, clients.countLabel]).toEqual([248, "248 clients"]);
    const proposals = link("Proposals");
    expect(proposals?.kind === "link" && proposals.count).toBe(5);
    const services = nav.find((i) => i.kind === "group");
    expect(services?.kind === "group" && services.items.map((s) => s.count)).toEqual([64, 91, 7, 11, undefined]);
  });
});

describe("dashboard: when a client counts as not responding", () => {
  it("is the day of the last missing-documents reminder", () => {
    expect(lastReminderDay([3, 7, 14])).toBe(14);
    expect(lastReminderDay([5, 21, 10])).toBe(21);
    expect(lastReminderDay("14")).toBeUndefined();
    expect(lastReminderDay([])).toBeUndefined();
  });
});

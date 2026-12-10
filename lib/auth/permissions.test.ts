import { describe, expect, it } from "vitest";
import { buildNav, canAccess, canUseTwoStepLogin, type NavItem } from "./permissions";

function labels(items: NavItem[]): string[] {
  return items.map((i) => i.label);
}

describe("canAccess", () => {
  it("keeps Staff out of Settings and Team", () => {
    expect(canAccess("settings", "staff")).toBe(false);
    expect(canAccess("settings-admin", "staff")).toBe(false);
    expect(canAccess("team", "staff")).toBe(false);
    expect(canAccess("clients", "staff")).toBe(true);
  });
  it("lets the Head of department into Team and the rules part of Settings only", () => {
    expect(canAccess("team", "head")).toBe(true);
    expect(canAccess("settings", "head")).toBe(true);
    expect(canAccess("settings-admin", "head")).toBe(false);
  });
  it("lets an Admin in everywhere", () => {
    for (const area of ["team", "settings", "settings-admin"] as const) {
      expect(canAccess(area, "admin")).toBe(true);
    }
  });
});

describe("buildNav", () => {
  it("shows the menu in the agreed order for an Admin", () => {
    expect(labels(buildNav("admin", { myOpenTasks: 3 }))).toEqual([
      "Dashboard",
      "My Work",
      "Calendar",
      "Clients",
      "Calculator",
      "Services",
      "Proposals",
      "Payments",
      "Team",
      "Settings",
    ]);
  });
  it("gives Staff no Team or Settings", () => {
    expect(labels(buildNav("staff", { myOpenTasks: 0 }))).toEqual([
      "Dashboard",
      "My Work",
      "Calendar",
      "Clients",
      "Calculator",
      "Services",
      "Proposals",
      "Payments",
    ]);
  });
  it("shows the open-task count on My Work and Pillar Two as on hold", () => {
    const nav = buildNav("staff", { myOpenTasks: 7 });
    const myWork = nav.find((i) => i.label === "My Work");
    expect(myWork?.kind === "link" && myWork.count).toBe(7);
    const services = nav.find((i) => i.kind === "group");
    expect(services?.kind === "group" && services.items.map((s) => `${s.label}${s.onHold ? " (on hold)" : ""}`)).toEqual([
      "Corporate Tax",
      "VAT",
      "Transfer Pricing",
      "E-invoicing",
      "Pillar Two (on hold)",
    ]);
  });
});

describe("two-step login", () => {
  it("is offered to the Admin and the Head of department, not Staff", () => {
    expect(canUseTwoStepLogin("admin")).toBe(true);
    expect(canUseTwoStepLogin("head")).toBe(true);
    expect(canUseTwoStepLogin("staff")).toBe(false);
  });
});

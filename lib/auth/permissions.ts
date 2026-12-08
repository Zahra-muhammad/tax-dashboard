/**
 * Who can open which part of the app. Pure data + functions, used by the
 * sidebar, by every page, and by the tests. The database enforces the same
 * rules again with Row Level Security, so hiding a link is never the only lock.
 */

export const ROLES = ["admin", "head", "staff"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  admin: "Admin",
  head: "Head of department",
  staff: "Staff",
};

export type Area =
  | "dashboard"
  | "my-work"
  | "calendar"
  | "clients"
  | "services"
  | "proposals"
  | "payments"
  | "team"
  | "settings" // Admin: everything. Head: only the "rules to confirm" section.
  | "settings-admin" // Admin-only sections of Settings
  | "outbox"
  | "account";

const ACCESS: Record<Area, readonly Role[]> = {
  dashboard: ROLES,
  "my-work": ROLES,
  calendar: ROLES,
  clients: ROLES,
  services: ROLES,
  proposals: ROLES,
  payments: ROLES,
  team: ["admin", "head"],
  settings: ["admin", "head"],
  "settings-admin": ["admin"],
  outbox: ["admin"],
  account: ROLES,
};

export function canAccess(area: Area, role: Role): boolean {
  return ACCESS[area].includes(role);
}

/** Two-step login (the brief, section 9): offered to the Admin and the Head of department. */
export function canUseTwoStepLogin(role: Role): boolean {
  return role === "admin" || role === "head";
}

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

export type TaxCode = "ct" | "vat" | "tp" | "einvoicing" | "pillar-two";

export interface NavLink {
  kind: "link";
  href: string;
  label: string;
  count?: number;
  /** read out by screen readers, e.g. "12 open tasks" */
  countLabel?: string;
}

export interface NavGroup {
  kind: "group";
  label: string;
  items: { href: string; label: string; tax: TaxCode; onHold?: boolean; count?: number }[];
}

export type NavItem = NavLink | NavGroup;

/** The sidebar, in the order the brief asks for, filtered by role. */
export interface NavCounts {
  /** all clients (not archived) */
  clients: number;
  /** proposals still in play: draft, waiting for approval, or sent */
  openProposals: number;
  /** open tasks per tax, everyone's */
  openByTax: Partial<Record<TaxCode, number>>;
}

export function buildNav(role: Role, options: { emailLive: boolean; myOpenTasks: number; counts?: NavCounts }): NavItem[] {
  const c = options.counts;
  const items: NavItem[] = [
    { kind: "link", href: "/dashboard", label: "Dashboard" },
    { kind: "link", href: "/my-work", label: "My Work", count: options.myOpenTasks, countLabel: `${options.myOpenTasks} open tasks` },
    { kind: "link", href: "/calendar", label: "Calendar" },
    { kind: "link", href: "/clients", label: "Clients", count: c?.clients, countLabel: c ? `${c.clients} clients` : undefined },
    // the CT & VAT calculator for quick checks (from a task it opens with "Open calculator")
    { kind: "link", href: "/calculator", label: "Calculator" },
    {
      kind: "group",
      label: "Services",
      items: [
        { href: "/services/ct", label: "Corporate Tax", tax: "ct", count: c?.openByTax.ct },
        { href: "/services/vat", label: "VAT", tax: "vat", count: c?.openByTax.vat },
        { href: "/services/tp", label: "Transfer Pricing", tax: "tp", count: c?.openByTax.tp },
        { href: "/services/einvoicing", label: "E-invoicing", tax: "einvoicing", count: c?.openByTax.einvoicing },
        { href: "/services/pillar-two", label: "Pillar Two", tax: "pillar-two", onHold: true },
      ],
    },
    { kind: "link", href: "/proposals", label: "Proposals", count: c?.openProposals, countLabel: c ? `${c.openProposals} open proposals` : undefined },
    { kind: "link", href: "/payments", label: "Payments" },
  ];
  if (canAccess("team", role)) items.push({ kind: "link", href: "/team", label: "Team" });
  // Settings is an Admin page. The Head of department also gets in, but only to
  // confirm tax rules (section 5A says the Head confirms them "in Settings").
  if (canAccess("settings", role)) items.push({ kind: "link", href: "/settings", label: "Settings" });
  if (canAccess("outbox", role) && !options.emailLive) items.push({ kind: "link", href: "/outbox", label: "Outbox" });
  return items;
}

/**
 * The pages the search box can open by their name: everything in the person's menu,
 * plus pages that aren't in the menu (Add a client, New task, each Settings section…).
 * Pure: no database. Only pages the person's role may open are listed.
 */
import type { NavItem, Role } from "@/lib/auth/permissions";
import type { PageEntry } from "./query";

/** Other words people may type for a menu page. */
const MENU_WORDS: Record<string, string> = {
  "/dashboard": "home overview summary",
  "/my-work": "my tasks assigned to me",
  "/calendar": "dates deadlines due schedule",
  "/clients": "companies customers list",
  "/calculator": "ct vat working papers compute",
  "/proposals": "quotes engagement letters fees",
  "/payments": "invoices money paid owed",
  "/team": "workload staff people reassign",
  "/settings": "admin setup",
};

const FOR_EVERYONE: PageEntry[] = [
  { label: "All tasks", href: "/tasks", words: "task list work" },
  { label: "Add a client", href: "/clients/new", words: "new client create onboard" },
  { label: "New task", href: "/tasks/new", words: "add task create" },
  { label: "New proposal", href: "/proposals/new", words: "add proposal quote create" },
  { label: "New invoice", href: "/payments/new", words: "add create raise bill invoice" },
  { label: "Don't let it slip", href: "/dashboard/slip", words: "slipping late at risk overdue" },
  { label: "Notifications", href: "/notifications", words: "bell updates alerts unread news" },
  { label: "Notification settings", href: "/account#notifications", words: "emails also email me turn off due soon overdue" },
  { label: "My account", href: "/account", words: "password profile login two-step" },
  { label: "Corporate tax calculator", href: "/calculator/ct", words: "ct calculator quick check taxable income profit" },
  { label: "VAT calculator", href: "/calculator/vat", words: "vat return calculator quick check payable refund" },
];

const FOR_ADMIN: PageEntry[] = [
  { label: "Import clients from Excel", href: "/clients/import", words: "upload spreadsheet" },
  { label: "Settings: General", href: "/settings/general", words: "company address trn minimum fee invoice terms" },
  { label: "Settings: Users & roles", href: "/settings/users", words: "logins people staff accounts" },
  { label: "Settings: Services", href: "/settings/services", words: "fees checklist scope" },
  { label: "Settings: Trackers", href: "/settings/trackers", words: "tracker types" },
  { label: "Settings: Tax rules", href: "/settings/rules", words: "rates thresholds penalties law" },
  { label: "Settings: Holidays", href: "/settings/holidays", words: "public holidays days off" },
  { label: "Settings: Email templates", href: "/settings/templates", words: "emails wording" },
  { label: "Settings: Bundles", href: "/settings/bundles", words: "packages" },
  { label: "Settings: Daily jobs", href: "/settings/jobs", words: "cron reminders run" },
  { label: "Settings: Audit log", href: "/settings/audit", words: "history changes who" },
  { label: "Settings: Assistant log", href: "/settings/assistant", words: "chatbot bot questions help" },
  { label: "Settings: Notification emails (demo)", href: "/settings/emails", words: "outbox email mail sent demo" },
];

const FOR_HEAD: PageEntry[] = [
  { label: "Tax rules to confirm", href: "/settings/rules", words: "rates thresholds penalties law settings" },
  { label: "Proposal approval", href: "/settings/approval", words: "minimum fee settings" },
];

export function searchPages(nav: NavItem[], role: Role): PageEntry[] {
  const menu: PageEntry[] = nav.flatMap((item) =>
    item.kind === "group"
      ? item.items.map((s) => ({ label: s.label, href: s.href, words: `service ${item.label.toLowerCase()}${s.onHold ? " on hold" : ""}` }))
      : [{ label: item.label, href: item.href, words: MENU_WORDS[item.href] }],
  );
  const more = role === "admin" ? [...FOR_EVERYONE, ...FOR_ADMIN] : role === "head" ? [...FOR_EVERYONE, ...FOR_HEAD] : FOR_EVERYONE;
  return [...menu, ...more];
}

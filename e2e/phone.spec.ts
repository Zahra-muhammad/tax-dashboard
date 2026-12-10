/**
 * Phase 9: every page on a phone-sized screen (Pixel 7 project): no sideways scrolling and no
 * error. The list pages, then one of each detail page (a demo client and each of its tabs, a
 * proposal, an invoice, a task and its calculator), and the pages before logging in.
 * Needs .env.local and `npm run seed`.
 */
import { expect, test, type Page } from "@playwright/test";
import { logIn, supabaseConfigured } from "./helpers";
import { testAdmin } from "./test-data";

test.skip(!supabaseConfigured, "Supabase is not configured in .env.local");

const PAGES = [
  "/dashboard", "/dashboard/slip", "/my-work", "/my-work?view=board", "/tasks", "/tasks/new", "/clients", "/clients/new", "/clients/import",
  "/calendar", "/services/ct", "/services/vat", "/services/tp", "/services/einvoicing", "/services/pillar-two",
  "/proposals", "/proposals/new", "/payments", "/payments?filter=all", "/calculator", "/calculator/ct", "/calculator/vat", "/team", "/outbox", "/account",
  "/settings/general", "/settings/users", "/settings/services", "/settings/trackers", "/settings/rules", "/settings/holidays",
  "/settings/templates", "/settings/bundles", "/settings/approval", "/settings/jobs", "/settings/audit", "/settings/assistant", "/notifications", "/payments/new",
];
const CLIENT_TABS = ["overview", "services", "calculations", "documents", "communication", "fees", "history"];

/** One demo row of each kind, for the detail pages. */
async function detailPages(): Promise<string[]> {
  const admin = testAdmin();
  const id = (what: string, res: { data: { id: unknown } | null; error: { message: string } | null }) => {
    if (res.error || !res.data) throw new Error(`No demo ${what} to open: ${res.error?.message ?? "none"} (run npm run seed)`);
    return String(res.data.id);
  };
  const client = id("client", await admin.from("clients").select("id").is("archived_at", null).eq("status", "active").not("legal_name", "like", "[TEST]%").limit(1).maybeSingle());
  const proposal = id("accepted proposal", await admin.from("proposals").select("id").is("archived_at", null).eq("status", "accepted").limit(1).maybeSingle());
  const draft = id("draft proposal", await admin.from("proposals").select("id").is("archived_at", null).eq("status", "draft").limit(1).maybeSingle());
  const invoice = id("issued invoice", await admin.from("invoices").select("id").is("archived_at", null).not("issued_at", "is", null).limit(1).maybeSingle());
  const toRaise = id("invoice to raise", await admin.from("invoices").select("id").is("archived_at", null).eq("status", "to_raise").limit(1).maybeSingle());
  return [
    ...CLIENT_TABS.map((t) => `/clients/${client}?tab=${t}`),
    `/clients/${client}/edit`,
    `/proposals/${proposal}`,
    `/proposals/${draft}/edit`,
    `/payments/${invoice}`,
    `/payments/${toRaise}`,
  ];
}

async function fits(page: Page, path: string) {
  await expect(page.getByText("Something went wrong on this page"), path).toHaveCount(0);
  await expect(page.getByText("We couldn't find that page"), path).toHaveCount(0);
  const extra = await overflow(page);
  expect(extra, `${path} is ${extra}px wider than the screen`).toBeLessThanOrEqual(1);
}

async function overflow(page: import("@playwright/test").Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

test("@phone every page fits the screen with no sideways scrolling and no error", async ({ page }) => {
  test.setTimeout(300_000);
  await logIn(page, "admin");
  for (const path of [...PAGES, ...(await detailPages())]) {
    await page.goto(path);
    await fits(page, path);
  }
});

test("@phone the pages before logging in fit too", async ({ page }) => {
  for (const path of ["/login", "/forgot-password"]) {
    await page.goto(path);
    await fits(page, path);
  }
});

test("@phone a task and its calculator fit a phone", async ({ page }) => {
  await logIn(page, "staff1");
  await page.goto("/tasks?filter=open");
  await page.locator("a[href^='/tasks/']").filter({ hasNotText: "New task" }).first().click();
  expect(await overflow(page)).toBeLessThanOrEqual(1);
  const calc = page.getByRole("link", { name: "Open calculator" });
  if (await calc.count()) {
    await calc.click();
    expect(await overflow(page)).toBeLessThanOrEqual(1);
  }
});

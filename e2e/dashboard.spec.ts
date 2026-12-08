/**
 * Phase 5: the dashboard through the real screens, on the demo seed. The brief's two tests:
 *
 * 1. Every dashboard number matches the list it opens: each of the 4 summary cards, every
 *    number in every "Services at a glance" row, and every Money tile; as Staff (always their
 *    own work) and as the Head of department in "My work" and in "Everyone".
 * 2. The near-threshold clients from the seed appear on the slip board: the one near
 *    AED 375,000 taxable sales (VAT registration) and the SBR client near AED 3,000,000 revenue.
 *
 * It only reads: no data is changed. Needs .env.local and `npm run seed`.
 */
import { expect, test, type Page } from "@playwright/test";
import { logIn, supabaseConfigured } from "./helpers";

test.skip(!supabaseConfigured, "Supabase is not configured in .env.local");

const CARDS = ["due_soon", "with_fta", "client_not_responding", "done_unbilled"] as const;
const SERVICE_ROWS = [
  ["CT", ["open", "due_soon", "overdue", "filed_this_month"]],
  ["VAT", ["open", "due_soon", "overdue", "filed_this_month"]],
  ["TP", ["open", "due_soon", "overdue", "filed_this_month"]],
  // FinApt doesn't file e-invoicing (it tracks what the provider owes): no "Filed" number
  ["EINV", ["open", "due_soon", "overdue"]],
] as const;
const MONEY = [
  ["invoiced", "payments", "issued_this_month"],
  ["received", "payments", "paid_this_month"],
  ["outstanding", "payments", "outstanding"],
  ["not-billed", "tasks", "done_unbilled"],
] as const;

type Check = { what: string; href: string; shown: string; on: "task_count" | "unbilled" | "payments"; card?: string };

/** "AED 1,234.50" / "1,234.50" → "1,234.50" */
const amount = (s: string | null) => (s ?? "").replace("AED", "").trim();

/** The number on the task list's header: "12 tasks." */
async function taskCount(page: Page): Promise<string> {
  const text = (await page.getByText(/^\d+ tasks?\b/).first().textContent()) ?? "";
  return /^(\d+)/.exec(text)?.[1] ?? "?";
}

async function collect(page: Page): Promise<Check[]> {
  const checks: Check[] = [];
  const href = async (el: ReturnType<Page["getByTestId"]>) => (await el.getAttribute("href")) ?? "";
  for (const key of CARDS) {
    const card = page.getByTestId(`card-${key}`);
    const shown = ((await card.getByTestId("card-value").textContent()) ?? "").trim();
    checks.push({ what: `card ${key}`, href: await href(card), shown: key === "done_unbilled" ? amount(shown) : shown, on: key === "done_unbilled" ? "unbilled" : "task_count" });
  }
  for (const [tax, filters] of SERVICE_ROWS) {
    for (const f of filters) {
      const cell = page.getByTestId(`service-${tax}-${f}`);
      checks.push({ what: `${tax} ${f}`, href: await href(cell), shown: ((await cell.textContent()) ?? "").trim(), on: "task_count" });
    }
  }
  for (const [tile, page_, filter] of MONEY) {
    const t = page.getByTestId(`dash-money-${tile}`);
    checks.push({ what: `money ${tile}`, href: await href(t), shown: amount(await t.getByTestId("money-value").textContent()), on: page_ === "payments" ? "payments" : "unbilled", card: filter });
  }
  return checks;
}

async function verify(page: Page, checks: Check[], scoped: boolean): Promise<string[]> {
  const lines: string[] = [];
  for (const c of checks) {
    // the scope travels with every link: "My work" stays "My work" on the list
    if (scoped) expect.soft(c.href, `${c.what} keeps My work`).toMatch(/mine=1/);
    await page.goto(c.href);
    const onList =
      c.on === "task_count"
        ? await taskCount(page)
        : c.on === "unbilled"
          ? amount(await page.getByTestId("unbilled-total").textContent())
          : amount(await page.getByTestId(`money-${c.card}`).getByTestId("money-value").textContent());
    expect.soft(onList, `${c.what}: dashboard ${c.shown}, list ${onList}`).toBe(c.shown);
    lines.push(`${c.what.padEnd(22)} dashboard ${c.shown.padStart(12)}   list ${onList.padStart(12)}   ${onList === c.shown ? "same" : "DIFFERENT"}`);
  }
  return lines;
}

const VIEWS = [
  { who: "staff1", url: "/dashboard", name: "Staff (Priya, always her own work)", scoped: true },
  { who: "head", url: "/dashboard?scope=mine", name: "Head of department, My work", scoped: true },
  { who: "head", url: "/dashboard?scope=everyone", name: "Head of department, Everyone", scoped: false },
] as const;

for (const v of VIEWS) {
  test(`every dashboard number matches the list it opens: ${v.name}`, async ({ page }) => {
    test.setTimeout(240_000);
    await logIn(page, v.who);
    await page.goto(v.url);
    if (v.who === "staff1") await expect(page.getByTestId("scope-toggle")).toHaveCount(0);
    else await expect(page.getByTestId("scope-toggle").getByRole("link", { name: v.scoped ? "My work" : "Everyone" })).toHaveAttribute("aria-current", "page");
    await expect(page.getByTestId("service-P2")).toContainText("On hold");

    const checks = await collect(page);
    expect(checks).toHaveLength(CARDS.length + 15 + MONEY.length);
    const lines = await verify(page, checks, v.scoped);
    console.log(`\n${v.name}: ${checks.length} numbers\n${lines.join("\n")}`);
  });
}

test("the near-threshold clients from the seed are on the slip board (Head, Everyone)", async ({ page }) => {
  await logIn(page, "head");
  await page.goto("/dashboard?scope=everyone");
  await page.getByRole("link", { name: /^See all \d+/ }).click();
  await expect(page).toHaveURL(/\/dashboard\/slip/);
  const row = (name: string) => page.locator("main li").filter({ hasText: name });

  // taxable sales near AED 375,000: must register for VAT within 30 days of passing it
  const vat = row("Jumeirah Bloom Florists LLC").filter({ hasText: "of the VAT threshold" });
  await expect(vat).toHaveCount(1);
  await expect(vat).toContainText("Taxable sales at 93% of the VAT threshold");
  await expect(vat).toContainText("AED 352,000 of AED 375,000 in 12 months");

  // an SBR client near AED 3,000,000 revenue: above it, Small Business Relief is lost
  const sbr = row("Lumen Education Centre LLC").filter({ hasText: "of the SBR limit" });
  await expect(sbr).toHaveCount(1);
  await expect(sbr).toContainText("Revenue at 95% of the SBR limit");
  await expect(sbr).toContainText("AED 2,850,000 of AED 3,000,000");
  console.log(`\nSlip board:\n  ${(await vat.innerText()).replace(/\s+/g, " ")}\n  ${(await sbr.innerText()).replace(/\s+/g, " ")}`);
});

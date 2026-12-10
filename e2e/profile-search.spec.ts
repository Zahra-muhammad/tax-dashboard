/**
 * 9 Dec 2026 (user): "search anything", ONE client profile with every service's status,
 * and the calculations in the client's profile (also from the quick calculator, with
 * "Save to a client"). Every record it makes belongs to a [TEST] client and is archived
 * when the run ends. Needs .env.local, `npm run db:push` and `npm run seed`.
 */
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { fakeTrn, logIn, supabaseConfigured } from "./helpers";
import { createTestClient } from "./test-data";

test.skip(!supabaseConfigured, "Supabase is not configured in .env.local");

const AL_NOOR = join(__dirname, "..", "tests", "calculator", "fixtures", "Test_Al_Noor_Trading_FY2025.xlsx");

test("search anything: a client by its TRN, a date, pages; tax rules and Admin pages only for those who may open them", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const trn = fakeTrn();
  const client = await createTestClient("Search Anything LLC", { vat_trn: trn });

  await logIn(page, "admin");
  const box = page.getByRole("combobox", { name: "Search anything" });

  // "/" opens it from anywhere on the page
  await page.locator("body").press("/");
  await expect(box).toBeFocused();
  await box.fill(trn);
  const hit = page.getByRole("option", { name: new RegExp(client.name.replace(/[[\]]/g, "\\$&")) });
  await expect(hit).toBeVisible({ timeout: 30_000 });
  await box.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/clients/${client.id}$`), { timeout: 30_000 });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(client.name);

  // Ctrl+K: a date opens the calendar on that day
  await page.keyboard.press("Control+k");
  await box.fill("today");
  await expect(page.getByRole("option", { name: /in the calendar/ })).toBeVisible({ timeout: 30_000 });

  // the Admin finds tax rules and Settings pages
  await box.fill("late registration");
  await expect(page.getByRole("group", { name: "Tax rules" })).toBeVisible({ timeout: 30_000 });
  await box.fill("users");
  await expect(page.getByRole("option", { name: /Settings: Users & roles/ })).toBeVisible();
  await box.press("Escape");
  await expect(box).toBeHidden();

  // Staff: no Settings pages and no tax rules in the search
  const ctx = await browser.newContext();
  const staff = await ctx.newPage();
  await logIn(staff, "staff1");
  await staff.getByRole("button", { name: "Search anything" }).first().click();
  const staffBox = staff.getByRole("combobox", { name: "Search anything" });
  const results = staff.getByRole("listbox", { name: "Results" });
  await staffBox.fill("users");
  await expect(results).toHaveAttribute("aria-busy", "false", { timeout: 30_000 });
  await expect(staff.getByRole("option", { name: /Settings: Users/ })).toHaveCount(0);
  await staffBox.fill("late registration");
  await expect(results).toHaveAttribute("aria-busy", "false", { timeout: 30_000 });
  await expect(staff.getByRole("group", { name: "Tax rules" })).toHaveCount(0);
  await ctx.close();
});

test("one client profile: a task sits inside it, every service shows its status, and a quick calculation is saved to the client", async ({ page }) => {
  test.setTimeout(240_000);
  const client = await createTestClient("One Profile Trading LLC");

  // a CT return for the client
  await logIn(page, "staff1");
  await page.goto("/tasks/new");
  await page.getByLabel("Client").selectOption({ label: client.name });
  await page.getByLabel("Service").selectOption({ label: "CT-1.4 CT Return Preparation & Filing" });
  await page.getByLabel("End of the tax period").fill("2025-12-31");
  await page.getByRole("button", { name: "Create task" }).click();
  await expect(page.getByText("Task created.")).toBeVisible({ timeout: 30_000 });
  const taskUrl = page.url().replace(/\?.*$/, "");

  // the task page is part of the client's profile: its header and tabs, under "Services"
  await expect(page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: client.name })).toBeVisible();
  const sections = page.getByRole("navigation", { name: "Client sections" });
  await expect(sections.getByRole("link", { name: /^Services/ })).toHaveAttribute("aria-current", "page");
  await expect(page.getByTestId("client-summary")).toBeVisible();

  // the client's overview: every service with its status
  await page.goto(`/clients/${client.id}`);
  const services = page.getByTestId("client-services");
  await expect(services).toBeVisible({ timeout: 30_000 });
  const row = services.locator('[data-service="CT-1.4"]');
  await expect(row).toContainText("CT Return Preparation & Filing");
  await expect(row).toContainText(/Step 1 of \d+/);
  await expect(row).toContainText(/Overdue|Due soon|In progress|Waiting on the client|With the FTA/);
  await expect(row).toHaveAttribute("href", new RegExp(taskUrl.replace(/^.*(\/tasks\/)/, "$1")));

  // nothing calculated yet: the return is listed under Calculations
  await page.getByRole("navigation", { name: "Client sections" }).getByRole("link", { name: /^Calculations/ }).click();
  await expect(page.getByText("Returns with no calculation yet")).toBeVisible({ timeout: 30_000 });

  // the quick calculator: a check, then "Save to a client"
  await page.goto("/calculator/ct");
  await expect(page.getByRole("heading", { name: "Corporate tax calculator" })).toBeVisible({ timeout: 60_000 });
  await page.setInputFiles("[data-testid=file-input]", [AL_NOOR]);
  await expect(page.getByTestId("tax-figure")).toHaveText("AED 44,010", { timeout: 30_000 });
  await page.getByRole("button", { name: "Save to a client" }).click();
  const panel = page.getByTestId("save-to-client");
  await panel.getByLabel("Client name or TRN").fill(client.name.replace("[TEST] ", ""));
  await panel.getByRole("button", { name: /^Save to CT Return Preparation & Filing/ }).click();

  // saved on the return, shown in the client's profile with its figure and file
  await expect(page).toHaveURL(new RegExp(`/clients/${client.id}\\?tab=calculations&calc_saved=1`), { timeout: 60_000 });
  await expect(page.getByText("Calculation saved to this client as version 1.")).toBeVisible();
  const calcs = page.getByTestId("client-calculations");
  await expect(calcs).toContainText("CT Return Preparation & Filing");
  await expect(calcs).toContainText(/Version 1 · saved/);
  await expect(calcs).toContainText("AED 44,010");
  await expect(calcs).toContainText("Test_Al_Noor_Trading_FY2025.xlsx");
  await expect(calcs.getByRole("link", { name: "Working papers (Excel)" })).toHaveAttribute("href", /\/api\/calculations\/[0-9a-f-]{36}\/xlsx$/);

  // and on the task's own calculator
  await calcs.getByRole("link", { name: "Open calculator" }).click();
  await expect(page.getByRole("heading", { name: "Corporate tax calculator" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("calc-status")).toContainText("version 1");
});

/**
 * Phase 1: log in as each role, check what each role can open, log out.
 * Needs .env.local and `npm run seed`.
 */
import { expect, test, type Page } from "@playwright/test";
import { existsSync } from "node:fs";
import { DEMO_USERS, demoPassword } from "../scripts/seed/users";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const configured = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").startsWith("http") && !(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").includes("your-project-ref");
test.skip(!configured, "Supabase is not configured in .env.local");

const byKey = (key: string) => {
  const u = DEMO_USERS.find((x) => x.key === key);
  if (!u) throw new Error(key);
  return u;
};

async function logIn(page: Page, key: string) {
  const user = byKey(key);
  await page.goto("/login");
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password").fill(demoPassword());
  await page.getByRole("button", { name: "Log in" }).click();
  // same wait as e2e/helpers.ts: the first log-in of a run can take longer than 5 s
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 30_000 });
  return user;
}

async function sidebarLabels(page: Page): Promise<string[]> {
  const nav = page.getByRole("navigation", { name: "Main" }).first();
  return (await nav.getByRole("link").allInnerTexts()).map((t) => t.split("\n")[0]?.trim() ?? "");
}

test("unknown visitors are sent to the login page", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login\?next=%2Fdashboard/);
});

test("a wrong password shows a plain message", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(byKey("staff1").email);
  await page.getByLabel("Password").fill("Not-The-Password-1!");
  await page.getByRole("button", { name: "Log in" }).click();
  // (Next.js also has a hidden role="alert" route announcer, so pick ours by its text)
  await expect(page.getByRole("alert").filter({ hasText: "don't match" })).toBeVisible();
});

test("Admin sees everything, including Settings", async ({ page }) => {
  const user = await logIn(page, "admin");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(user.fullName.split(" ")[0] ?? "");
  // no DEMO DATA strip (user, 10 Dec 2026): demo data is removed from the terminal (npm run seed:reset)
  await expect(page.getByTestId("demo-banner")).toHaveCount(0);
  const labels = await sidebarLabels(page);
  for (const item of ["Dashboard", "My Work", "Calendar", "Clients", "Proposals", "Payments", "Team", "Settings"]) {
    expect(labels).toContain(item);
  }
  expect(labels).not.toContain("Outbox"); // removed (user, 10 Dec 2026)
  await page.goto("/settings/general");
  await expect(page.getByText("Minimum fee before Head approval (AED)")).toBeVisible();
  await page.goto("/team");
  await expect(page.getByTestId("no-access")).toHaveCount(0);
});

test("Head of department gets Team and the tax rules, not the Admin settings", async ({ page }) => {
  await logIn(page, "head");
  const labels = await sidebarLabels(page);
  expect(labels).toContain("Team");
  expect(labels).toContain("Settings");
  expect(labels).not.toContain("Outbox");
  await page.goto("/settings/rules");
  await expect(page.getByRole("button", { name: "Confirm" }).first()).toBeVisible();
  await page.goto("/settings/general");
  await expect(page.getByTestId("no-access")).toBeVisible();
});

test("Staff can't open Settings or Team", async ({ page }) => {
  await logIn(page, "staff1");
  const labels = await sidebarLabels(page);
  expect(labels).not.toContain("Team");
  expect(labels).not.toContain("Settings");
  expect(labels).not.toContain("Outbox");
  for (const path of ["/settings", "/settings/general", "/settings/users", "/team"]) {
    await page.goto(path);
    await expect(page.getByTestId("no-access"), path).toBeVisible();
  }
});

test("logging out ends the session", async ({ page }) => {
  await logIn(page, "staff2");
  await page.getByRole("button", { name: "Log out" }).first().click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login/);
});

test("on a phone the sidebar becomes a menu button @phone", async ({ page }) => {
  await logIn(page, "staff3");
  const menu = page.getByRole("button", { name: "Open menu" });
  await expect(menu).toBeVisible();
  await menu.click();
  await expect(page.getByRole("dialog", { name: "Menu" }).getByRole("link", { name: "Clients" })).toBeVisible();
});

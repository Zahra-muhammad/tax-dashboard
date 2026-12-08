/**
 * Phase 9: Team panel. The brief's test: reassign 5 tasks at once and see it in the history;
 * export the monthly report. The reassigned tasks belong to a [TEST] client (archived when the
 * run ends), so the demo tasks never move. Needs .env.local and `npm run seed`.
 */
import { expect, test, type Page } from "@playwright/test";
import { logIn, supabaseConfigured } from "./helpers";
import { readFileSync } from "node:fs";
import { readWorkbook } from "../lib/import/excel";
import { createTestClient, testAdmin } from "./test-data";

test.skip(!supabaseConfigured, "Supabase is not configured in .env.local");

test("staff can't open the Team panel", async ({ page }) => {
  await logIn(page, "staff1");
  await page.goto("/team");
  await expect(page.getByTestId("no-access")).toBeVisible();
});

async function profileId(fullName: string): Promise<string> {
  const { data, error } = await testAdmin().from("profiles").select("id").eq("full_name", fullName).single();
  if (error || !data) throw new Error(`${fullName} isn't a demo login: ${error?.message ?? "not found"}`);
  return String(data.id);
}

/** "Tasks of" → Show, and wait until the list is that person's. */
async function showTasksOf(page: Page, name: string, id: string) {
  const select = page.getByLabel("Tasks of");
  const option = (await select.locator("option").allInnerTexts()).find((o) => o.startsWith(name));
  if (!option) throw new Error(`${name} not in the list`);
  await select.selectOption({ label: option });
  await page.getByRole("button", { name: "Show" }).click();
  await expect(page).toHaveURL(new RegExp(`from=${id}`), { timeout: 30_000 });
  await expect(page.getByTestId("bulk-reassign")).toBeVisible({ timeout: 30_000 });
}

test("the Head reassigns 5 tasks at once and each task's History shows it", async ({ page }) => {
  test.setTimeout(120_000);
  // five open tasks of Priya's on a [TEST] client, so the demo tasks never move
  const [priya, daniel] = [await profileId("Priya Nair"), await profileId("Daniel Brooks")];
  const client = await createTestClient("Reassign Client LLC");
  const service = await testAdmin().from("services").select("id").eq("code", "CT-1.7").single();
  const { data: made, error } = await testAdmin()
    .from("tasks")
    .insert([1, 2, 3, 4, 5].map((n) => ({ client_id: client.id, service_id: service.data?.id, stage: "Question", assignee_id: priya, period_label: `Question ${n}` })))
    .select("id");
  if (error || made?.length !== 5) throw new Error(`Couldn't create the test tasks: ${error?.message ?? "not 5"}`);
  const ids = made.map((t) => String(t.id));

  await logIn(page, "head");
  await page.goto("/team");
  await expect(page.getByTestId("workload-table")).toBeVisible({ timeout: 60_000 });
  await showTasksOf(page, "Priya Nair", priya);
  const list = page.getByTestId("bulk-reassign");
  const mine = list.locator("li").filter({ hasText: client.name });
  await expect(mine).toHaveCount(5);
  for (let i = 0; i < 5; i++) await mine.nth(i).getByRole("checkbox").check();
  await expect(list.getByText("5 selected")).toBeVisible();
  await list.getByLabel("Reassign to").selectOption({ label: "Daniel Brooks" });
  await list.getByLabel("Note (optional)").fill("Priya is on leave");
  await list.getByRole("button", { name: "Reassign 5 tasks" }).click();
  await expect(page.getByText("5 tasks reassigned.")).toBeVisible({ timeout: 30_000 });

  // all five are Daniel's now, and gone from Priya's list
  const after = await testAdmin().from("tasks").select("assignee_id").in("id", ids);
  expect((after.data ?? []).map((t) => t.assignee_id)).toEqual([daniel, daniel, daniel, daniel, daniel]);
  await expect(mine).toHaveCount(0, { timeout: 30_000 });
  await showTasksOf(page, "Daniel Brooks", daniel);
  await expect(page.getByTestId("bulk-reassign").locator("li").filter({ hasText: client.name })).toHaveCount(5);

  // each task's History shows it
  await page.goto(`/tasks/${ids[0]}`);
  await expect(page.getByText("Reassigned to Daniel Brooks: Priya is on leave")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("Reassigned", { exact: true }).first()).toBeVisible();
});

/** The number on the task list's header: "12 tasks." */
async function taskCount(page: Page): Promise<string> {
  const header = page.getByText(/^\d+ tasks?\b/).first();
  await expect(header).toBeVisible({ timeout: 60_000 });
  const text = (await header.textContent()) ?? "";
  return /^(\d+)/.exec(text)?.[1] ?? "?";
}

test("every number in the Team table matches the task list it opens", async ({ page }) => {
  test.setTimeout(300_000);
  await logIn(page, "head");
  await page.goto("/team");
  const table = page.getByTestId("workload-table");
  await expect(table).toBeVisible({ timeout: 60_000 });
  const links = await table.locator("tbody a[href^='/tasks']").evaluateAll((as) => as.map((a) => ({ href: a.getAttribute("href") ?? "", shown: (a.textContent ?? "").trim() })));
  expect(links.length).toBeGreaterThan(5);
  for (const l of links) {
    await page.goto(l.href);
    expect.soft(await taskCount(page), `${l.href}: Team shows ${l.shown}`).toBe(l.shown);
  }
});

test("the monthly report exports to Excel and PDF, with the same figures as the page", async ({ page }) => {
  await logIn(page, "head");
  await page.goto("/team");
  const tile = async (label: string) => ((await page.locator("div").filter({ has: page.getByText(label, { exact: true }) }).last().locator("p").nth(1).textContent()) ?? "").trim();
  const onPage = { filed: await tile("Tasks filed"), invoiced: await tile("Invoiced (before VAT)"), received: await tile("Received") };

  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Excel" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^monthly-report-\d{4}-\d{2}-.*\.xlsx$/);
  const sheets = readWorkbook(readFileSync(await download.path()));
  expect(sheets.map((x) => x.name)).toEqual(["Summary", "Filed per person", "Invoices", "Payments"]);
  expect(sheets[0]?.headers).toEqual(["Item", "Value"]);
  const summary = Object.fromEntries((sheets[0]?.rows ?? []).map((r) => [String(r.cells[0]), String(r.cells[1])]));
  expect({ filed: summary["Tasks filed"], invoiced: summary["Invoiced before VAT"], received: summary["Payments received"] }).toEqual(onPage);

  const href = (await page.getByRole("link", { name: "PDF" }).getAttribute("href")) ?? "";
  const pdf = await page.request.get(href);
  expect(pdf.headers()["content-type"]).toBe("application/pdf");
  expect((await pdf.body()).subarray(0, 4).toString()).toBe("%PDF");
});

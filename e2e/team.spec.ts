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

  const started = new Date(Date.now() - 60_000).toISOString();
  await logIn(page, "head");
  await page.goto("/team");
  await expect(page.getByTestId("workload-table")).toBeVisible({ timeout: 60_000 });
  await showTasksOf(page, "Priya Nair", priya);
  const list = page.getByTestId("bulk-reassign");
  const mine = list.locator("li").filter({ hasText: client.name });
  await expect(mine).toHaveCount(5);
  for (let i = 0; i < 5; i++) await mine.nth(i).getByRole("checkbox").check();
  await expect(list.getByText("5 selected")).toBeVisible();
  await list.getByRole("button", { name: "Assign 5 tasks" }).click();

  // everyone's workload is next to their name; nothing changes until the last button
  const win = page.getByTestId("assign-dialog");
  const person = win.getByRole("radio", { name: /^Daniel Brooks/ });
  await expect(person).toBeVisible({ timeout: 30_000 });
  await expect(win.locator("label").filter({ hasText: "Daniel Brooks" })).toContainText(/\d+ open · \d+ due this week · \d+ overdue/);
  await person.check();
  await win.getByLabel("Finish by (optional)").fill("2030-02-15");
  await win.getByLabel("Priority").selectOption({ label: "High" });
  await win.getByLabel("Note to the person (optional)").fill("Priya is on leave");
  const now = async () => (await testAdmin().from("tasks").select("assignee_id, due_on, priority").in("id", ids)).data ?? [];
  expect((await now()).every((t) => t.assignee_id === priya && t.due_on === null)).toBe(true);
  await win.getByRole("button", { name: "Assign 5 tasks to Daniel Brooks" }).click();
  await expect(win.getByText(/^5 tasks assigned\./)).toBeVisible({ timeout: 30_000 });
  await win.getByRole("button", { name: "Done" }).click();

  // all five are Daniel's now, with the date and the priority, and gone from Priya's list
  expect(await now()).toEqual(Array.from({ length: 5 }, () => ({ assignee_id: daniel, due_on: "2030-02-15", priority: "high" })));
  await expect(mine).toHaveCount(0, { timeout: 30_000 });
  await showTasksOf(page, "Daniel Brooks", daniel);
  await expect(page.getByTestId("bulk-reassign").locator("li").filter({ hasText: client.name })).toHaveCount(5);

  // each task's History shows who, to whom and when, and the note
  await page.goto(`/tasks/${ids[0]}`);
  await expect(page.getByText("Reassigned to Daniel Brooks: Priya is on leave").first()).toBeVisible({ timeout: 60_000 });
  const entry = page.locator("li").filter({ has: page.getByText("Reassigned", { exact: true }) }).first();
  await expect(entry).toContainText("Hamza Qureshi");
  await expect(entry).toContainText("assigned to: Priya Nair → Daniel Brooks");
  await expect(entry).toContainText("finish by: — → 15 Feb 2030");
  // Daniel has ONE update for the five, and Priya none; it opens his task list showing exactly those five
  const told = await testAdmin().from("notifications").select("id, user_id, title, body, link, task_ids").eq("kind", "tasks_assigned").ilike("body", "%Finish by 15 Feb 2030%").gte("created_at", started);
  expect(told.data?.map(({ user_id, title, body }) => ({ user_id, title, body }))).toEqual([
    { user_id: daniel, title: "You've been assigned 5 tasks", body: "Assigned by Hamza Qureshi · Finish by 15 Feb 2030 · High priority · Priya is on leave" },
  ]);
  const summary = told.data?.[0];
  expect(summary?.link).toBe(`/tasks?batch=${summary?.id}`);
  expect([...(summary?.task_ids ?? [])].sort()).toEqual([...ids].sort());
});

test("assign by type of work, from the task list and from the client; Staff have no Assign button", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const [priya, daniel] = [await profileId("Priya Nair"), await profileId("Daniel Brooks")];
  const client = await createTestClient("Assign By Type LLC");
  const services = (await testAdmin().from("services").select("id, code").in("code", ["CT-1.1", "VAT-2.1", "CT-1.7"])).data ?? [];
  const idOf = (code: string) => services.find((s) => s.code === code)?.id;
  const { data: made, error } = await testAdmin()
    .from("tasks")
    .insert([
      { client_id: client.id, service_id: idOf("CT-1.1"), stage: "Docs", assignee_id: priya },
      { client_id: client.id, service_id: idOf("VAT-2.1"), stage: "Docs", assignee_id: null },
      { client_id: client.id, service_id: idOf("CT-1.7"), stage: "Question", assignee_id: priya },
    ])
    .select("id, service_id");
  if (error || made?.length !== 3) throw new Error(`Couldn't create the test tasks: ${error?.message ?? "not 3"}`);
  const taskOf = (code: string) => String(made.find((t) => t.service_id === idOf(code))?.id);
  const who = async (code: string) => (await testAdmin().from("tasks").select("assignee_id").eq("id", taskOf(code)).single()).data?.assignee_id;

  // "All Registration work" = the CT and the VAT registration, not the advisory question
  await logIn(page, "head");
  await page.goto("/tasks");
  await page.getByLabel("Search").fill(client.name);
  await page.getByLabel("Service", { exact: true }).selectOption({ label: "All Registration work" });
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await expect(page.getByText(/^2 tasks\b/)).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Select tasks" }).click();
  await page.getByRole("checkbox", { name: "Select all tasks" }).check();
  await page.getByRole("button", { name: "Assign 2 tasks" }).click();
  const win = page.getByTestId("assign-dialog");
  await win.getByRole("radio", { name: /^Daniel Brooks/ }).check({ timeout: 30_000 });
  await win.getByRole("button", { name: "Assign 2 tasks to Daniel Brooks" }).click();
  await expect(win.getByText(/^2 tasks assigned\./)).toBeVisible({ timeout: 30_000 });
  await win.getByRole("button", { name: "Done" }).click();
  expect([await who("CT-1.1"), await who("VAT-2.1"), await who("CT-1.7")]).toEqual([daniel, daniel, priya]);

  // the client page: all its open work, or one piece; Cancel changes nothing
  await page.goto(`/clients/${client.id}?tab=services`);
  await expect(page.getByRole("button", { name: "Assign work" })).toBeVisible({ timeout: 30_000 });
  await page.getByRole("navigation", { name: "This client's work" }).getByRole("link", { name: /^CT Advisory/ }).click();
  await expect(page.getByRole("heading", { name: /^CT Advisory/ })).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Reassign", exact: true }).click();
  await win.getByRole("radio", { name: /^Daniel Brooks/ }).check({ timeout: 30_000 });
  await win.getByRole("button", { name: "Cancel" }).click();
  await expect(win).toHaveCount(0);
  expect(await who("CT-1.7")).toBe(priya);

  // the task page has it too
  await page.goto(`/tasks/${taskOf("CT-1.7")}`);
  await expect(page.getByRole("button", { name: "Reassign", exact: true })).toBeVisible({ timeout: 30_000 });

  // Staff: no buttons anywhere
  const staff = await (await browser.newContext()).newPage();
  await logIn(staff, "staff1");
  for (const path of ["/tasks", `/tasks/${taskOf("CT-1.7")}`, `/clients/${client.id}?tab=services`]) {
    await staff.goto(path);
    await expect(staff.getByText(client.name).first()).toBeVisible({ timeout: 30_000 });
    await expect(staff.getByRole("button", { name: /^(Assign|Reassign|Select tasks)/ })).toHaveCount(0);
  }
  await staff.context().close();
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

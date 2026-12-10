/** Phase 3: tasks. Needs .env.local and `npm run seed`. */
import { expect, test } from "@playwright/test";
import { logIn, supabaseConfigured } from "./helpers";
import { daysBetween, dubaiToday, isoDate } from "../lib/tax-rules/dates";
import { createTestClient, testAdmin } from "./test-data";

test.skip(!supabaseConfigured, "Supabase is not configured in .env.local");

// the tests work on their own [TEST] client (archived after the run), never on demo clients
let client: { id: string; name: string };
test.beforeAll(async () => {
  client = await createTestClient("Task Client LLC");
});

test("create a task: checklist copied, deadline from the rule; Pillar Two can't be chosen", async ({ page }) => {
  await logIn(page, "staff1");
  await page.goto("/tasks/new");
  const options = await page.getByLabel("Service").locator("option").allInnerTexts();
  expect(options.some((o) => o.startsWith("P2-"))).toBe(false);

  await page.getByLabel("Client").selectOption({ label: client.name });
  await page.getByLabel("Service").selectOption({ label: "CT-1.4 CT Return Preparation & Filing" });
  await page.getByLabel("End of the tax period").fill("2025-12-31");
  await expect(page.getByText("30 Sep 2026")).toBeVisible();
  await expect(page.getByText("Not yet confirmed by the tax team").first()).toBeVisible();
  await page.getByRole("button", { name: "Create task" }).click();
  await expect(page.getByText("Task created. The checklist was copied from the service.")).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /Audited Financial Statements/ })).toBeVisible();
});

test("the client's Services tab shows the work in full, also after a look at another tab", async ({ page }) => {
  await logIn(page, "staff1");
  await page.goto("/my-work");
  await page.goto(`/clients/${client.id}`);
  const tabs = page.getByRole("navigation", { name: "Client sections" });
  const full = async () => {
    await expect(page.getByRole("heading", { name: /CT Return Preparation & Filing/ })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("list", { name: "Stages" })).toBeVisible();
    for (const card of ["Checklist", "Timeline", "Comments", "Actions", "Details", "History"]) await expect(page.getByRole("heading", { name: card, exact: true }), card).toBeVisible();
    await expect(page.getByRole("checkbox", { name: /Audited Financial Statements/ })).toBeVisible();
  };
  // from the client
  await tabs.getByRole("link", { name: /^Services/ }).click();
  await full();
  // from the task's own page: Overview, and back to the same piece of work
  const { data: task } = await testAdmin().from("tasks").select("id").eq("client_id", client.id).single();
  await page.goto(`/tasks/${task?.id}`);
  await full();
  await tabs.getByRole("link", { name: /^Overview/ }).click();
  await expect(page.getByTestId("client-services")).toBeVisible({ timeout: 30_000 });
  await tabs.getByRole("link", { name: /^Services/ }).click();
  await expect(page).toHaveURL(new RegExp(`tab=services&task=${task?.id}`));
  await full();
});

test("New task from a client's page lists only that client's services", async ({ page }) => {
  await logIn(page, "staff1");
  await page.goto(`/clients/${client.id}`);
  await page.getByRole("link", { name: "New task" }).click();
  await expect(page.getByText("Only this client's services are listed.")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByLabel("Client", { exact: true })).toHaveValue(client.name);
  expect(await page.getByLabel("Service").locator("option").allInnerTexts()).toEqual(["Choose a service", "CT-1.4 CT Return Preparation & Filing"]);
  await page.getByRole("link", { name: "Show all services" }).click();
  await expect(page.getByLabel("Service").locator("option", { hasText: "VAT-2.1" })).toHaveCount(1);
  await expect(page.getByLabel("Client", { exact: true }).locator("option:checked")).toHaveText(client.name);
});

test("move stages: forward by clicking, backwards needs a reason", async ({ page }) => {
  await logIn(page, "staff1");
  // the task the first test made for the [TEST] client
  await page.goto(`/clients/${client.id}?tab=services`);
  const stages = page.getByRole("list", { name: "Stages" });
  const next = stages.getByRole("button").filter({ hasNotText: "✓" }).nth(1);
  const nextName = (await next.innerText()).trim();
  await next.click();
  await expect(stages.getByRole("button", { name: nextName })).toHaveAttribute("aria-current", "step");
  page.once("dialog", (d) => d.accept("Client sent new figures"));
  await stages.getByRole("button", { name: /✓/ }).last().click();
  // the reason is kept as a comment, and the History shows it too
  await expect(page.getByText(/Moved back from .*Client sent new figures/)).toHaveCount(2);
});

test("a deregistration past its ~120 days shows its day count in red", async ({ page }) => {
  // The seed starts it 131 days before the day the demo data is loaded, so on later days the count is
  // higher: work it out from the stored start date, the same way the app does (Dubai today).
  const admin = testAdmin();
  const { data: client } = await admin.from("clients").select("id").eq("legal_name", "Sandstone Printing Press LLC").is("archived_at", null).single();
  const { data: service } = await admin.from("services").select("id").eq("code", "CT-1.2").single();
  const { data: tasks } = await admin.from("tasks").select("started_at").eq("client_id", client?.id ?? "").eq("service_id", service?.id ?? "").is("archived_at", null);
  expect(tasks, "Sandstone has one CT deregistration in the demo data").toHaveLength(1);
  const day = daysBetween(isoDate(String(tasks?.[0]?.started_at)), dubaiToday());
  expect(day).toBeGreaterThanOrEqual(131);

  await logIn(page, "head");
  await page.goto("/tasks?filter=past_expected");
  const label = page.getByText(`Day ${day} of ~120`);
  await expect(label).toBeVisible();
  await expect(label).toHaveClass(/text-red-fg/);
});

test("My Work board shows stage columns", async ({ page }) => {
  await logIn(page, "staff1");
  await page.goto("/my-work?view=board");
  await expect(page.getByText("Returns")).toBeVisible();
});

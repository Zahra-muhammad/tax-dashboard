import { expect, test } from "@playwright/test";
import { dayLabel } from "../lib/calendar";
import { addDays, dubaiToday } from "../lib/tax-rules/dates";
import { logIn, supabaseConfigured } from "./helpers";
import { createTestClient, testAdmin } from "./test-data";

test.skip(!supabaseConfigured, "needs Supabase in .env.local");

test("the events list keeps Overdue, Upcoming and Done apart, for the month or a picked day", async ({ page }) => {
  const today = dubaiToday();
  const longAgo = addDays(today, -400);
  const client = await createTestClient("Calendar Trading LLC");
  const service = await testAdmin().from("services").select("id, short_name").eq("code", "CT-1.7").single();
  if (!service.data) throw new Error("CT-1.7 is missing");
  // advice due today, advice due long ago (still open), and advice closed today
  const row = (period_label: string, legal_deadline: string | null) => ({
    client_id: client.id,
    service_id: service.data?.id,
    stage: "Question",
    period_label,
    legal_deadline,
    legal_deadline_source: legal_deadline ? "manual" : "none",
  });
  const made = await testAdmin()
    .from("tasks")
    .insert([row("Calendar open", today), row("Calendar late", longAgo), row("Calendar closed", null)])
    .select("id, period_label");
  expect(made.error).toBeNull();
  const closedId = made.data?.find((t) => t.period_label === "Calendar closed")?.id;
  const closed = await testAdmin().from("tasks").update({ stage: "Closed", status: "closed", closed_at: new Date().toISOString() }).eq("id", closedId);
  expect(closed.error).toBeNull();

  await logIn(page, "admin");
  await page.goto(`/calendar?view=month&date=${today}`);
  const side = page.getByTestId("calendar-side");
  const sideTitle = page.getByTestId("calendar-side-title");
  await expect(sideTitle).toHaveText("Your events", { timeout: 30_000 });
  const ours = (where: ReturnType<typeof page.getByTestId>) => where.getByRole("link", { name: new RegExp(client.name.replace(/[[\]]/g, "\\$&")) });

  // the deadline missed 400 days ago is under Overdue (oldest first), with how late it is
  const overdue = side.getByTestId("section-overdue");
  await expect(ours(overdue)).toHaveCount(1);
  await expect(ours(overdue)).toContainText("400 days overdue");
  // today's is under Upcoming, not Overdue
  await expect(ours(side.getByTestId("section-upcoming"))).toHaveCount(1);
  await expect(ours(side.getByTestId("section-upcoming"))).toContainText("Due today");

  // Done: the closed one, and only finished work
  await side.getByRole("tab", { name: /Done/ }).click();
  await expect(ours(side)).toHaveCount(1);
  await expect(side.getByTestId("done-row").filter({ hasText: client.name })).toHaveAttribute("href", `/tasks/${closedId}`);
  await expect(side.getByTestId("event-row")).toHaveCount(0);

  // pick today: only today's things (no Overdue, which is all before today)
  await side.getByRole("tab", { name: /^All/ }).click();
  await page.getByRole("button", { name: new RegExp(`^${dayLabel(today, today)}:`) }).click();
  await expect(sideTitle).toHaveText(dayLabel(today, today));
  await expect(side.getByTestId("section-overdue")).toHaveCount(0);
  await expect(ours(side.getByTestId("section-upcoming"))).toHaveCount(1);

  // switch "Done" off in the key: the Done section goes, Upcoming stays
  await side.getByRole("button", { name: "Show the whole month" }).click();
  await page.getByRole("button", { name: /^Done\s*\d+$/ }).click();
  await expect(side.getByTestId("section-done")).toHaveCount(0);
  await expect(side.getByTestId("done-row")).toHaveCount(0);
  await expect(ours(side.getByTestId("section-upcoming"))).toHaveCount(1);
  await page.getByRole("button", { name: /^Done\s*\d+$/ }).click();
  await expect(sideTitle).toHaveText("Your events");
});

test("Staff see the side panel for their own work, without the Everyone switch", async ({ page }) => {
  await logIn(page, "staff1");
  await page.goto("/calendar");
  await expect(page.getByTestId("calendar-side")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("tab", { name: /^All/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("link", { name: "Everyone" })).toHaveCount(0);
});

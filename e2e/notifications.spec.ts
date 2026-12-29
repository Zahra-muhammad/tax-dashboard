/**
 * Part B: the bell, its panel, the Notifications page and each person's own settings, in a real
 * browser. The reminder it sends is about a [TEST] client's task.
 * Needs .env.local, `npm run seed` and the migrations 20261210000200 and 20261210000300.
 */
import { expect, test, type Page } from "@playwright/test";
import { logIn, supabaseConfigured } from "./helpers";
import { createTestClient, testAdmin } from "./test-data";

test.skip(!supabaseConfigured, "Supabase is not configured in .env.local");

const profileId = async (name: string) => String((await testAdmin().from("profiles").select("id").eq("full_name", name).single()).data?.id);
/** The bell's unread count (0 = no badge). Read from data-count: above 9 the badge shows "9+". */
async function unread(page: Page): Promise<number> {
  const badge = page.getByTestId("bell-count").filter({ visible: true }); // the laptop menu and the phone bar each have one
  return (await badge.count()) ? Number(await badge.getAttribute("data-count")) : 0;
}

test("a reminder shows on the colleague's bell without a reload; opening it marks it as read", async ({ browser }) => {
  test.setTimeout(150_000);
  const daniel = await profileId("Daniel Brooks");
  const client = await createTestClient("Bell Client LLC");
  const service = await testAdmin().from("services").select("id").eq("code", "CT-1.7").single();
  const made = await testAdmin().from("tasks").insert({ client_id: client.id, service_id: service.data?.id, stage: "Question", assignee_id: daniel, period_label: "Bell" }).select("id").single();
  const task = String(made.data?.id);

  const his = await (await browser.newContext({ reducedMotion: "reduce" })).newPage();
  await logIn(his, "staff3");
  await his.goto("/calendar");
  const before = await unread(his);
  await his.waitForTimeout(3_000); // let the live line connect

  const hers = await (await browser.newContext({ reducedMotion: "reduce" })).newPage();
  await logIn(hers, "head");
  await hers.goto(`/tasks/${task}`);
  await hers.getByText("Remind a colleague").click();
  await expect(hers.getByLabel("Who", { exact: true })).toHaveValue(daniel);
  await hers.getByLabel("Message (optional)").fill("The client called about this");
  await hers.getByRole("button", { name: "Send reminder" }).click();
  await expect(hers.getByText(/Reminder sent/).first()).toBeVisible({ timeout: 30_000 });

  // nobody pressed reload on his side
  await expect.poll(() => unread(his), { timeout: 30_000 }).toBe(before + 1);
  await his.getByTestId("bell").filter({ visible: true }).click();
  const list = his.getByRole("dialog", { name: "Notifications" });
  const item = list.getByRole("link").filter({ hasText: client.name });
  await expect(item).toContainText("Reminder from Hamza Qureshi");
  await expect(item).toContainText("The client called about this");
  await expect(item).toHaveAttribute("data-unread", "true");
  await item.click();
  await expect(his).toHaveURL(new RegExp(`/tasks/${task}`), { timeout: 30_000 });
  await expect.poll(() => unread(his), { timeout: 30_000 }).toBe(before);

  // the page: under "Assigned to me", and not under "Due soon"
  await his.goto("/notifications?show=assigned");
  await expect(his.getByTestId("notifications").getByRole("link").filter({ hasText: client.name }).first()).toBeVisible();
  await his.goto("/notifications?show=due_soon");
  await expect(his.getByRole("link").filter({ hasText: client.name })).toHaveCount(0);
});

test("each person chooses what they hear about; their choice stays", async ({ page }) => {
  await logIn(page, "staff3");
  await page.goto("/account#notifications");
  const approvals = page.getByLabel("Approvals", { exact: true });
  const was = await approvals.inputValue();
  const save = async (value: string) => {
    await page.getByLabel("Approvals", { exact: true }).selectOption(value);
    const form = page.locator("form").filter({ has: page.getByLabel("Approvals", { exact: true }) });
    await form.getByRole("button", { name: "Save" }).click();
    await expect(form.getByText("Saved.")).toBeVisible({ timeout: 30_000 });
  };
  try {
    await save("off");
    await page.reload();
    await expect(page.getByLabel("Approvals", { exact: true })).toHaveValue("off");
  } finally {
    await save(was);
  }
});

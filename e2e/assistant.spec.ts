/**
 * Part C: FinApt's own assistant in a real browser. Layer 1 only (no model needed). The work it
 * assigns belongs to a [TEST] client, so the demo tasks never move.
 * Needs .env.local, `npm run seed` and the migration 20261210000300.
 */
import { expect, test, type Page } from "@playwright/test";
import { logIn, supabaseConfigured } from "./helpers";
import { createTestClient, testAdmin } from "./test-data";

test.skip(!supabaseConfigured, "Supabase is not configured in .env.local");

const panel = (page: Page) => page.getByTestId("assistant");
const lastTurn = (page: Page) => panel(page).getByTestId("assistant-turn").last();

async function open(page: Page) {
  await page.getByTestId("assistant-open").click();
  await expect(panel(page)).toBeVisible();
}
/** Opens one of the person's chats from the list. */
async function openChat(page: Page, title: string) {
  await panel(page).getByRole("button", { name: "Your chats" }).click();
  await panel(page).getByTestId("assistant-chats").getByText(title).first().click();
  await expect(panel(page).getByTestId("assistant-turn").first()).toBeVisible({ timeout: 30_000 });
}
/** Types a sentence and waits for its answer. */
async function ask(page: Page, text: string) {
  await panel(page).getByLabel("Your message").fill(text);
  await panel(page).getByRole("button", { name: "Send", exact: true }).click();
  await expect(lastTurn(page)).toContainText(text, { timeout: 30_000 });
  await expect(panel(page).getByText("One moment…")).toHaveCount(0, { timeout: 30_000 });
}
const profileId = async (name: string) => String((await testAdmin().from("profiles").select("id").eq("full_name", name).single()).data?.id);

test("the Head assigns work by typing: it asks what is missing, changes nothing before Confirm, and Undo puts it back", async ({ page }) => {
  test.setTimeout(150_000);
  const [priya, daniel] = [await profileId("Priya Nair"), await profileId("Daniel Brooks")];
  const client = await createTestClient("Quillon Assistant LLC");
  const service = await testAdmin().from("services").select("id").eq("code", "CT-1.7").single();
  const made = await testAdmin()
    .from("tasks")
    .insert([1, 2].map((n) => ({ client_id: client.id, service_id: service.data?.id, stage: "Question", assignee_id: priya, period_label: `Question ${n}` })))
    .select("id");
  const ids = (made.data ?? []).map((t) => String(t.id));
  expect(ids).toHaveLength(2);
  const owners = async () => (await testAdmin().from("tasks").select("assignee_id, due_on").in("id", ids)).data ?? [];

  await logIn(page, "head");
  await open(page);
  // the client's own name, without the mark, as a person would type it
  await ask(page, `assign work for ${client.name.replace("[TEST] ", "")} to Daniel`);
  await expect(lastTurn(page)).toContainText("Which ones should go to Daniel Brooks?");
  await ask(page, "all");
  await expect(lastTurn(page)).toContainText("By when should they be finished?");
  await ask(page, "15 Feb 2030, note: please start with the older one");

  const card = lastTurn(page).getByTestId("assistant-card");
  await expect(card).toContainText("Assign 2 tasks to Daniel Brooks");
  await expect(card).toContainText("Finish by: 15 Feb 2030");
  expect((await owners()).map((t) => t.assignee_id)).toEqual([priya, priya]); // nothing yet

  await card.getByRole("button", { name: "Confirm" }).click();
  await expect(lastTurn(page).getByRole("status")).toBeVisible({ timeout: 30_000 });
  expect(await owners()).toEqual([1, 2].map(() => ({ assignee_id: daniel, due_on: "2030-02-15" })));

  // the task's History says who did it, and how
  await page.goto(`/tasks/${ids[0]}`);
  await expect(page.getByText(/via the assistant/).first()).toBeVisible();
  await open(page); // a new page load starts with the greeting; the chat is in the list
  await openChat(page, `Assign work for ${client.name.replace("[TEST] ", "").split(" ")[0]}`);
  await lastTurn(page).getByRole("button", { name: "Undo" }).click();
  await expect(lastTurn(page).getByRole("status")).toContainText("Undone: 2 tasks are back as before.", { timeout: 30_000 });
  expect(await owners()).toEqual([1, 2].map(() => ({ assignee_id: priya, due_on: null })));

  // Cancel: the card ends, nothing changes
  await ask(page, `assign all work for ${client.name.replace("[TEST] ", "")} to Daniel, no date`);
  await lastTurn(page).getByRole("button", { name: "Cancel" }).click();
  await expect(lastTurn(page)).toContainText("Cancelled. Nothing was changed.", { timeout: 30_000 });
  expect((await owners()).map((t) => t.assignee_id)).toEqual([priya, priya]);
});

test("Staff: no assigning, answers with their source, “I don't know”, “I didn't understand”, and removing a chat", async ({ page }) => {
  test.setTimeout(120_000);
  await logIn(page, "staff1");
  await open(page);

  await ask(page, "assign registration work to Daniel");
  await expect(lastTurn(page)).toContainText("Only the Head of department or an Admin can assign work");
  await expect(lastTurn(page).getByTestId("assistant-card")).toHaveCount(0);

  await ask(page, "how do I add a client?");
  await expect(lastTurn(page).getByTestId("assistant-source")).toContainText("Guide: Clients");

  await ask(page, "file the VAT return");
  await expect(lastTurn(page)).toContainText(/never file/i);
  await expect(lastTurn(page).getByTestId("assistant-card")).toHaveCount(0);

  await ask(page, "what is the capital gains rate in France?");
  await expect(lastTurn(page)).toContainText("I don't know – please ask the tax team.");

  const odd = `blorf wibble ${Date.now()}`;
  await ask(page, odd);
  await expect(lastTurn(page)).toContainText("I didn’t understand. Did you mean:");
  await expect(lastTurn(page).getByRole("button", { name: "Help with this page" })).toBeVisible();

  // it knows the page you are on, and stays open when you move
  await page.getByRole("link", { name: "Calendar", exact: true }).first().click();
  await expect(page).toHaveURL(/\/calendar/, { timeout: 30_000 });
  await expect(panel(page)).toBeVisible();
  await ask(page, "Help with this page");
  await expect(lastTurn(page).getByTestId("assistant-source")).toContainText("Guide: Calendar");

  // gone from the person's own list, after asking once
  const first = "Assign registration work to Daniel";
  await panel(page).getByRole("button", { name: "Your chats" }).click();
  const all = panel(page).getByTestId("assistant-chats").getByRole("listitem");
  const mine = all.first(); // the latest
  await expect(mine).toContainText(first);
  await expect(panel(page).getByText("Loading your chats…")).toHaveCount(0);
  const before = await all.filter({ hasText: first }).count();
  await mine.getByRole("button", { name: `Remove “${first}”` }).click();
  await mine.getByRole("button", { name: "Remove?" }).click();
  await expect(all.filter({ hasText: first })).toHaveCount(before - 1, { timeout: 30_000 });

  await page.goto("/settings/assistant");
  await expect(page.getByTestId("no-access")).toBeVisible();

  // the Admin still has it in the log, under "Didn't understand"
  await page.context().clearCookies();
  await logIn(page, "admin");
  await page.goto("/settings/assistant?show=not_understood");
  const row = page.getByTestId("assistant-log").locator("li").filter({ hasText: odd });
  await expect(row).toContainText("Priya Nair");
  await expect(row).toContainText("Didn’t understand");
});

test("it greets you by name; each chat is separate, and only your own are listed", async ({ page }) => {
  test.setTimeout(120_000);
  const mark = Date.now();
  await logIn(page, "staff1");
  await open(page);
  await expect(panel(page)).toContainText("Hi Priya!");
  await expect(panel(page)).toContainText("This is your personal assistant.");

  await ask(page, `how do I add a client? ${mark}`);
  await panel(page).getByRole("button", { name: "Back to the start" }).click();
  await expect(panel(page)).toContainText("Hi Priya!");
  await expect(panel(page).getByTestId("assistant-turn")).toHaveCount(0);
  await ask(page, `how do I raise an invoice? ${mark}`);
  await expect(panel(page).getByTestId("assistant-turn")).toHaveCount(1); // a chat of its own

  // after a new page load both are there; the first one opens with its own question only
  await page.reload();
  await open(page);
  await openChat(page, `How do I add a client? ${mark}`);
  await expect(panel(page).getByTestId("assistant-turn")).toHaveCount(1);
  await ask(page, "and how do I add a contact?");
  await expect(panel(page).getByTestId("assistant-turn")).toHaveCount(2);

  // closing and opening keeps the chat as it was
  await page.keyboard.press("Escape");
  await expect(panel(page)).toBeHidden();
  await page.getByTestId("assistant-open").click();
  await expect(panel(page).getByTestId("assistant-turn")).toHaveCount(2);

  // somebody else: their own name, and none of these chats
  await page.context().clearCookies();
  await logIn(page, "admin");
  await open(page);
  await expect(panel(page)).toContainText(/Hi (?!Priya)\w+!/);
  await panel(page).getByRole("button", { name: "Your chats" }).click();
  await expect(panel(page).getByText("Loading your chats…")).toHaveCount(0, { timeout: 30_000 });
  await expect(panel(page).getByText(String(mark))).toHaveCount(0);
});

test("the Admin can switch the assistant off for everyone", async ({ page }) => {
  const set = async (value: boolean) => {
    const { error } = await testAdmin().from("settings").update({ value }).eq("key", "assistant_enabled");
    if (error) throw new Error(error.message);
  };
  await logIn(page, "admin");
  await expect(page.getByTestId("assistant-open")).toBeVisible();
  try {
    await page.goto("/settings/general");
    const setting = page.getByRole("listitem").filter({ hasText: "The round face at the bottom right of every page" });
    await setting.getByRole("combobox").selectOption({ label: "No" });
    await setting.getByRole("button", { name: "Save" }).click();
    await expect(setting.getByText("Saved")).toBeVisible({ timeout: 30_000 });
    await page.goto("/calendar");
    await expect(page.getByRole("heading", { name: "Calendar", exact: true }).first()).toBeVisible();
    await expect(page.getByTestId("assistant-open")).toHaveCount(0);
  } finally {
    await set(true);
  }
});

test("@phone the assistant opens from its face in the corner and fits the screen", async ({ page }) => {
  await logIn(page, "staff1");
  await page.getByRole("button", { name: "Ask the assistant" }).click();
  await expect(panel(page)).toBeVisible();
  const box = await panel(page).boundingBox();
  expect(box && box.x >= 0 && box.x + box.width <= (page.viewportSize()?.width ?? 0)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  expect(box && box.y >= 0).toBe(true);
  await panel(page).getByRole("button", { name: "Close the assistant" }).click();
  await expect(panel(page)).toBeHidden();
});

/**
 * Emails while EMAIL_LIVE is off: a document request sent from a task is saved but never sent, and
 * the page says so. Everything it makes belongs to a [TEST] client.
 * Needs .env.local and `npm run seed`, with EMAIL_LIVE off (the default).
 */
import { expect, test } from "@playwright/test";
import { logIn, supabaseConfigured, uniqueSuffix } from "./helpers";
import { createTestClient, testAdmin } from "./test-data";

test.skip(!supabaseConfigured, "Supabase is not configured in .env.local");

test("nothing is sent while EMAIL_LIVE is off, and the app says so: a document request from a task", async ({ browser }) => {
  test.setTimeout(120_000);
  const address = `emails-${uniqueSuffix()}@example.test`;
  const client = await createTestClient("Email Client LLC");
  const contact = await testAdmin().from("client_contacts").insert({ client_id: client.id, name: "Amina Test", email: address, is_primary: true });
  expect(contact.error).toBeNull();

  // a member of staff creates a CT return task and asks the client for the missing documents
  const staffCtx = await browser.newContext();
  const staff = await staffCtx.newPage();
  await logIn(staff, "staff1");
  await staff.goto("/tasks/new");
  await staff.getByLabel("Client").selectOption({ label: client.name });
  await staff.getByLabel("Service").selectOption({ label: "CT-1.4 CT Return Preparation & Filing" });
  await staff.getByLabel("End of the tax period").fill("2025-12-31");
  await staff.getByRole("button", { name: "Create task" }).click();
  await expect(staff.getByText("Task created.")).toBeVisible({ timeout: 30_000 });
  await staff.getByRole("button", { name: /Request missing documents/ }).click();
  await expect(staff.getByText("Request saved. Emails are switched off, so nothing was sent: ask the client for the documents yourself.")).toBeVisible({ timeout: 30_000 });

  // in the database: held, never sent
  const rows = await testAdmin().from("email_outbox").select("status, sent_at").eq("client_id", client.id);
  expect(rows.data).toEqual([{ status: "held", sent_at: null }]);

  await staffCtx.close();
});

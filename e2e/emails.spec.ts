/**
 * Phase 4: emails while EMAIL_LIVE is off. A document request sent from a task goes to the
 * Outbox and is held there (nothing is sent), shown exactly as the client would see it.
 * The Outbox is Admin-only. Everything it makes belongs to a [TEST] client.
 * Needs .env.local and `npm run seed`, with EMAIL_LIVE off (the default).
 */
import { expect, test } from "@playwright/test";
import { logIn, supabaseConfigured, uniqueSuffix } from "./helpers";
import { createTestClient, testAdmin } from "./test-data";

test.skip(!supabaseConfigured, "Supabase is not configured in .env.local");

test("emails wait in the outbox while EMAIL_LIVE is off: a document request from a task is held, shown as the client would see it", async ({ browser }) => {
  test.setTimeout(120_000);
  const address = `outbox-${uniqueSuffix()}@example.test`;
  const client = await createTestClient("Outbox Client LLC");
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
  await expect(staff.getByText("Request added to the outbox.")).toBeVisible({ timeout: 30_000 });

  // staff can't open the Outbox
  await staff.goto("/outbox");
  await expect(staff.getByTestId("no-access")).toContainText("The Outbox is only available to the Admin");

  // the Admin sees it held, not sent, and can read it as the client would
  const adminCtx = await browser.newContext();
  const admin = await adminCtx.newPage();
  await logIn(admin, "admin");
  await admin.goto("/outbox");
  await expect(admin.getByText("Real emails are switched OFF.")).toBeVisible();
  const email = admin.getByTestId("outbox-email").filter({ hasText: address });
  await expect(email).toHaveCount(1);
  await expect(email.getByText("Held (not sent)")).toBeVisible();
  await email.locator("summary").first().click();
  await expect(email.getByRole("link", { name: client.name })).toBeVisible();
  const frame = email.frameLocator("iframe");
  await expect(frame.locator("body")).toContainText(/document/i);

  // and in the database: held, never sent
  const rows = await testAdmin().from("email_outbox").select("status, sent_at").eq("client_id", client.id);
  expect(rows.data).toEqual([{ status: "held", sent_at: null }]);

  await staffCtx.close();
  await adminCtx.close();
});

/**
 * An uploaded document ticks its checklist item; only the person doing the work ticks by hand.
 * Needs the database updates 20261210000400 and 20261210000500.
 */
import { expect, test } from "@playwright/test";
import { logIn, supabaseConfigured, TINY_PDF } from "./helpers";
import { createTestClient, testAdmin } from "./test-data";

test.skip(!supabaseConfigured, "Supabase is not configured in .env.local");

test("uploading the trade licence ticks it on the checklist; a colleague sees the checklist but can't tick it", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const client = await createTestClient("Checklist Tick LLC");
  await logIn(page, "staff1");
  await page.goto(`/tasks/new?client=${client.id}`);
  await page.getByLabel("Service").selectOption({ label: "CT-1.1 CT Registration" });
  await page.getByRole("button", { name: "Create task" }).click();
  await expect(page.getByText("Task created.")).toBeVisible({ timeout: 30_000 });
  const licence = page.getByRole("checkbox", { name: "Valid Trade License" });
  await expect(licence).not.toBeChecked();

  // from the client's Documents tab; the type is read from the file's name
  await page.goto(`/clients/${client.id}?tab=documents`);
  await page.getByLabel("File").setInputFiles({ name: "Passport of owner.pdf", mimeType: "application/pdf", buffer: TINY_PDF });
  await expect(page.getByLabel("Document type")).toHaveValue("Passport");
  await page.getByLabel("File").setInputFiles({ name: "Trade Licence 2027.pdf", mimeType: "application/pdf", buffer: TINY_PDF });
  await expect(page.getByLabel("Document type")).toHaveValue("Trade License");
  await page.getByRole("button", { name: "Upload" }).click();
  await expect(page.getByText("Uploaded. Ticked on the checklist: Valid Trade License.")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("navigation", { name: "Client sections" }).getByRole("link", { name: /^Services/ }).click();
  await expect(licence).toBeChecked({ timeout: 30_000 });
  await expect(page.getByRole("checkbox", { name: "Certificate of Incorporation" })).not.toBeChecked();

  // another staff member: sees everything, ticks nothing
  const other = await (await browser.newContext()).newPage();
  await logIn(other, "staff2");
  await other.goto(`/clients/${client.id}?tab=services`);
  const theirs = other.getByRole("checkbox", { name: "Certificate of Incorporation" });
  await expect(theirs).toBeVisible({ timeout: 30_000 });
  await expect(theirs).toBeDisabled();
  await expect(other.getByText(/^1 of \d+ received\. Only .+ can tick it\.$/)).toBeVisible();
  await other.context().close();

  // new work for the same client: the licence is already there
  const { data } = await testAdmin().from("client_documents").select("doc_type").eq("client_id", client.id);
  expect(data?.map((d) => d.doc_type)).toEqual(["Trade License"]);
  await page.goto(`/tasks/new?client=${client.id}`);
  await page.getByLabel("Service").selectOption({ label: "VAT-2.1 VAT Registration" });
  await page.getByRole("button", { name: "Create task" }).click();
  await expect(page.getByText("Task created.")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("checkbox", { name: "Valid Trade License" })).toBeChecked();
});

test("a file picked while the page is still loading gets its type too, not the first one in the list", async ({ page }) => {
  test.setTimeout(120_000);
  const client = await createTestClient("Slow Page LLC");
  await logIn(page, "staff1");
  // the page shows at once, its scripts arrive 3 seconds later (a slow connection)
  await page.route("**/_next/static/**/*.js*", async (route) => {
    await new Promise((done) => setTimeout(done, 3000));
    await route.continue();
  });
  await page.goto(`/clients/${client.id}?tab=documents`, { waitUntil: "commit" });
  await page.getByLabel("File").setInputFiles({ name: "Passport of owner.pdf", mimeType: "application/pdf", buffer: TINY_PDF });
  await expect(page.getByLabel("Document type")).toHaveValue("Trade License"); // nobody is listening yet
  await expect(page.getByLabel("Document type")).toHaveValue("Passport", { timeout: 30_000 });
});

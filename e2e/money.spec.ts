/**
 * Phases 6–7: a proposal to accepted, then its advance invoice raised and paid, through the
 * real screens: 100% advance holds the work until paid; a partial payment sets "Partly paid";
 * the rest sets "Received" and releases the work. For a [TEST] client (archived when the run ends).
 * Raising an invoice issues a real tax invoice number (numbers never have gaps), so never run
 * the browser tests against the live system once real invoices are being issued.
 * Needs .env.local and `npm run seed`.
 */
import { expect, test } from "@playwright/test";
import { logIn, supabaseConfigured } from "./helpers";
import { createTestClient, fillDocumentDetails, testAdmin } from "./test-data";

test.skip(!supabaseConfigured, "Supabase is not configured in .env.local");

test("a proposal goes to accepted, then the advance invoice is raised and paid", async ({ page }) => {
  test.setTimeout(120_000);
  const client = await createTestClient("Advance Invoice LLC", { address: "Office 12, Business Bay Tower, Dubai, UAE" });
  await testAdmin().from("client_contacts").insert({ client_id: client.id, name: "Omar Test", email: `advance-${Date.now()}@example.test`, is_primary: true });
  page.on("dialog", (d) => void d.accept());
  await logIn(page, "head");

  await page.goto("/proposals/new");
  await page.getByLabel("Client", { exact: true }).selectOption({ label: client.name });
  await page.getByLabel(/^VAT-2\.2 /).check();
  await page.getByLabel("Fee in AED").first().fill("4,000");
  await page.getByLabel("Payment term").selectOption({ label: "100% in advance" });
  await page.getByRole("button", { name: "Save and preview" }).click();
  await expect(page).toHaveURL(/\/proposals\/[0-9a-f-]{36}/, { timeout: 30_000 });
  const proposalId = /\/proposals\/([0-9a-f-]{36})/.exec(page.url())?.[1] ?? "";
  await expect(page.getByText(/FA-TAX-\d{4}-\d{4,}/).first()).toBeVisible();

  await fillDocumentDetails(proposalId);
  await page.getByRole("button", { name: "Send to client" }).click();
  await expect(page.getByText(/^Marked as sent\./)).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Client accepted" }).click();
  await expect(page.getByRole("button", { name: "Renew for next year" })).toBeVisible({ timeout: 30_000 });

  // 100% in advance: one invoice for the whole fee, ready to raise now
  const invoice = await testAdmin().from("invoices").select("id, status, amount_fils").eq("proposal_id", proposalId).single();
  expect(invoice.data).toMatchObject({ status: "to_raise", amount_fils: 400_000 });
  // the work waits for the money
  const task = await testAdmin().from("tasks").select("id").eq("client_id", client.id).limit(1).single();
  await page.goto(`/tasks/${task.data?.id}`);
  await expect(page.getByText("Hold until paid", { exact: true })).toBeVisible({ timeout: 30_000 });

  await page.goto(`/payments/${invoice.data?.id}`);
  await page.getByRole("button", { name: "Raise invoice" }).click();
  await expect(page.getByText(/Invoice FA-INV-\d{4}-\d{4,} raised/)).toBeVisible({ timeout: 30_000 });
  // a valid tax invoice: FinApt's and the client's details are on it, as kept when it was issued
  await expect(page.getByTestId("invoice-parties")).toContainText(client.name);
  await expect(page.getByTestId("invoice-parties")).toContainText("Office 12, Business Bay Tower, Dubai, UAE");

  const outstanding = (await page.getByText(/Outstanding: AED [\d,.]+/).innerText()).match(/AED (\d[\d,]*(?:\.\d+)?)/)?.[1] ?? "";
  expect(outstanding).toBe("4,200"); // AED 4,000 + VAT 5%

  // part of it: Partly paid
  await page.getByLabel("Amount received (AED)").fill("2,000");
  await page.getByRole("button", { name: "Record payment" }).click();
  await expect(page.getByText("Payment of AED 2,000 recorded.")).toBeVisible({ timeout: 30_000 });
  await page.reload();
  await expect(page.locator("h1 + div").getByText("Partly paid", { exact: true })).toBeVisible();
  await expect(page.locator("div", { hasText: /^Paid \/ credited \/ outstanding/ }).last()).toContainText("AED 2,000 / AED 0 / AED 2,200");

  // the rest: Received
  await page.getByLabel("Amount received (AED)").fill("2,200");
  await page.getByRole("button", { name: "Record payment" }).click();
  // paid in full: nothing outstanding (the payment form goes away once nothing is owed)
  await expect(page.locator("div", { hasText: /^Paid \/ credited \/ outstanding/ }).last()).toContainText("AED 4,200 / AED 0 / AED 0", { timeout: 30_000 });
  await expect(page.getByRole("listitem").filter({ hasText: "bank transfer" })).toHaveCount(2);
  await expect.poll(async () => (await testAdmin().from("invoices").select("status").eq("id", invoice.data?.id ?? "").single()).data?.status).toBe("received");
  await page.reload();
  await expect(page.locator("h1 + div").getByText("Received", { exact: true })).toBeVisible();

  // paid: the work is released
  await page.goto(`/tasks/${task.data?.id}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Hold until paid", { exact: true })).toHaveCount(0);
});


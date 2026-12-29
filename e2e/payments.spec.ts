/**
 * Phase 7: payments through the real screens, on [TEST] clients (archived when the run ends).
 *
 * The brief's test: each payment term makes "Raise invoice" appear at the right moment; a partial
 * payment sets "Partly paid"; a 31-day overdue invoice alerts the Head.
 *   - here: "on submission" and "50% advance, 50% on draft" through proposals, tasks and the
 *     invoice page; anything to raise for more than 10 days on the slip board; what blocks a
 *     tax invoice; the e-invoicing fees owed to FinApt; the Excel export.
 *   - money.spec.ts: 100% advance ("Hold until paid"), a partial payment (Partly paid), then
 *     Received.
 *   - tests/db/payments.test.ts: all five terms, the client reminders at 7, 14 and 30 days and
 *     the Head's alert at 31 days, on the real migrations and the real daily job (a browser
 *     can't move the daily job 31 days ahead).
 * Nothing here raises an invoice: a tax invoice number can never be taken back.
 * Needs .env.local and `npm run seed` (minimum fee for approval: AED 1,000).
 */
import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { readWorkbook } from "../lib/import/excel";
import { logIn, supabaseConfigured } from "./helpers";
import { createTestClient, fillDocumentDetails, testAdmin } from "./test-data";

test.skip(!supabaseConfigured, "Supabase is not configured in .env.local");

/** A [TEST] client with an address (a tax invoice needs it) and a contact for emails. */
async function invoiceClient(base: string): Promise<{ id: string; name: string }> {
  const client = await createTestClient(base, { address: "Office 7, Business Bay Tower, Dubai, UAE" });
  const { error } = await testAdmin().from("client_contacts").insert({ client_id: client.id, name: "Accounts Test", email: `accounts-${Date.now()}@example.test`, is_primary: true });
  if (error) throw new Error(error.message);
  return client;
}

/** Through the proposal screens: build, send, mark accepted. Returns the proposal id. */
async function acceptedProposal(page: Page, client: string, service: RegExp, fee: string, term: string): Promise<string> {
  await page.goto("/proposals/new");
  await page.getByLabel("Client", { exact: true }).selectOption({ label: client });
  await page.getByLabel(service).check();
  await page.getByLabel("Fee in AED").first().fill(fee);
  await page.getByLabel("Payment term").selectOption({ label: term });
  await page.getByRole("button", { name: "Save and preview" }).click();
  await expect(page).toHaveURL(/\/proposals\/[0-9a-f-]{36}/, { timeout: 30_000 });
  const id = /\/proposals\/([0-9a-f-]{36})/.exec(page.url())?.[1] ?? "";
  await fillDocumentDetails(id);
  await page.getByRole("button", { name: "Send to client" }).click();
  await expect(page.getByText(/^Marked as sent\./)).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Client accepted" }).click();
  await expect(page.getByRole("button", { name: "Renew for next year" })).toBeVisible({ timeout: 30_000 });
  return id;
}

async function invoicesOf(proposalId: string) {
  const { data, error } = await testAdmin().from("invoices").select("id, status, trigger_event, raise_from, amount_fils").eq("proposal_id", proposalId).order("trigger_event");
  if (error) throw new Error(error.message);
  return data ?? [];
}

const raiseButton = (page: Page) => page.getByRole("button", { name: "Raise invoice" });

test.describe("payments", () => {
  test.beforeEach(({ page }) => {
    page.on("dialog", (d) => void d.accept());
  });

  test('on submission: "Raise invoice" appears only when the work is submitted', async ({ page }) => {
    test.setTimeout(150_000);
    const client = await invoiceClient("On Submission LLC");
    await logIn(page, "head");
    const proposalId = await acceptedProposal(page, client.name, /^TP-3\.1 /, "3,000", "On submission");

    const [invoice] = await invoicesOf(proposalId);
    expect(invoice).toMatchObject({ status: "to_raise", trigger_event: "filed", raise_from: null, amount_fils: 300_000 });
    await page.goto(`/payments/${invoice?.id}`);
    await expect(page.getByText("Not ready to raise yet")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText("Waiting for the work to be submitted.")).toBeVisible();
    await expect(raiseButton(page)).toHaveCount(0);

    // TP benchmarking is "submitted" when it is Delivered
    const task = await testAdmin().from("tasks").select("id").eq("client_id", client.id).single();
    await page.goto(`/tasks/${task.data?.id}`);
    const stages = page.getByRole("list", { name: "Stages" });
    await stages.getByRole("button", { name: "Delivered" }).click();
    await expect(stages.getByRole("button", { name: "Delivered" })).toHaveAttribute("aria-current", "step", { timeout: 30_000 });

    await page.goto(`/payments/${invoice?.id}`);
    await expect(raiseButton(page)).toBeEnabled({ timeout: 60_000 });
    await expect(page.getByText(/must be issued within 14 days of supply/)).toBeVisible();
    await page.goto("/payments?filter=ready");
    await expect(page.getByRole("row").filter({ hasText: client.name })).toContainText("Raise invoice");
  });

  test('50% advance, 50% on draft: half on acceptance, half when the draft goes to the client', async ({ page }) => {
    test.setTimeout(150_000);
    const client = await invoiceClient("Half And Half LLC");
    await logIn(page, "head");
    const proposalId = await acceptedProposal(page, client.name, /^CT-1\.7 /, "4,000", "50% in advance, 50% on draft");

    const invoices = await invoicesOf(proposalId);
    const advance = invoices.find((i) => i.trigger_event === "acceptance");
    const onDraft = invoices.find((i) => i.trigger_event === "draft_sent");
    expect([advance?.amount_fils, onDraft?.amount_fils]).toEqual([200_000, 200_000]);

    await page.goto(`/payments/${advance?.id}`);
    await expect(raiseButton(page)).toBeEnabled({ timeout: 60_000 });
    await page.goto(`/payments/${onDraft?.id}`);
    await expect(page.getByText("Waiting for the draft to go to the client.")).toBeVisible({ timeout: 60_000 });
    await expect(raiseButton(page)).toHaveCount(0);

    const task = await testAdmin().from("tasks").select("id").eq("client_id", client.id).single();
    await page.goto(`/tasks/${task.data?.id}`);
    await page.getByRole("button", { name: "Send draft for client approval" }).click();
    await expect(page.getByText(/Draft marked as sent\./)).toBeVisible({ timeout: 30_000 });

    await page.goto(`/payments/${onDraft?.id}`);
    await expect(raiseButton(page)).toBeEnabled({ timeout: 60_000 });
  });

  test("an invoice still to raise after 11 days is on the slip board, and a missing address blocks it", async ({ page }) => {
    test.setTimeout(120_000);
    // no address on the client record: the tax invoice can't be raised until it is added
    const client = await createTestClient("Slow Invoice LLC");
    const dubaiToday = new Date(Date.now() + 4 * 3600 * 1000);
    const raiseFrom = new Date(dubaiToday.getTime() - 11 * 86_400_000).toISOString().slice(0, 10);
    const { data: invoice, error } = await testAdmin()
      .from("invoices")
      .insert({ client_id: client.id, description: "[TEST] Advisory", trigger_event: "manual", raise_from: raiseFrom, date_of_supply: raiseFrom, vat_rate_bp: 500, amount_fils: 200_000, vat_fils: 10_000, total_fils: 210_000 })
      .select("id")
      .single();
    if (error) throw new Error(error.message);

    await logIn(page, "head");
    await page.goto("/dashboard/slip");
    const item = page.getByRole("link").filter({ hasText: client.name });
    await expect(item).toContainText("Invoice still to raise after 11 days", { timeout: 60_000 });
    await expect(item).toContainText("Tax invoices are due within 14 days of supply.");
    await item.click();
    await expect(page).toHaveURL(new RegExp(`/payments/${invoice.id}`), { timeout: 30_000 });

    await expect(page.getByTestId("raise-blockers")).toContainText("The client's address isn't on the client record yet.", { timeout: 60_000 });
    await expect(raiseButton(page)).toBeDisabled();
    await expect(page.getByTestId("raise-blockers").getByRole("link", { name: "Add it" })).toHaveAttribute("href", `/clients/${client.id}/edit`);
  });

  test("shows the e-invoicing fees owed to FinApt and exports a simple workbook", async ({ page }) => {
    test.setTimeout(120_000);
    await logIn(page, "head");
    const { data: engagements, error } = await testAdmin().from("einvoicing_engagements").select("status, fee_owed_to_finapt_fils").is("archived_at", null);
    if (error) throw new Error(error.message);
    const owed = (engagements ?? []).reduce((s, e) => s + (e.status === "payment_received" ? 0 : Number(e.fee_owed_to_finapt_fils)), 0);

    await page.goto("/payments");
    await expect(page.getByRole("heading", { name: "E-invoicing: fees owed to FinApt" })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId("einvoicing-row")).toHaveCount((engagements ?? []).length);
    const shown = (await page.getByTestId("einvoicing-owed").innerText()).match(/AED ([\d,]+(?:\.\d+)?)/)?.[1] ?? "";
    expect(Math.round(Number(shown.replace(/,/g, "")) * 100)).toBe(owed);

    const res = await page.request.get("/api/payments/export");
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("spreadsheetml");
    const sheets = readWorkbook(await res.body());
    expect(sheets.map((s) => s.name)).toEqual(["Invoices", "Payments", "Credit notes", "E-invoicing fees"]);
    const headers = Object.fromEntries(sheets.map((s) => [s.name, s.headers]));
    expect(headers.Invoices).toEqual([
      "Invoice no.", "Status", "Client", "Client TRN", "Description", "Issue date", "Date of supply", "Due date",
      "Amount before VAT (AED)", "VAT rate (%)", "VAT (AED)", "Total (AED)", "No charge reason",
    ]);
    expect(headers.Payments).toEqual(["Date", "Invoice no.", "Client", "Amount (AED)", "Method", "Reference"]);
    expect(headers["E-invoicing fees"]).toEqual(["Client", "Provider", "Status", "Fee owed to FinApt (AED)", "Received on"]);
  });
});

test("Staff make an invoice by hand, without a proposal, check it and change it while it waits", async ({ page }) => {
  const client = await invoiceClient("Own Invoice LLC");
  await logIn(page, "staff1");
  await page.goto("/payments");
  await page.getByRole("link", { name: "New invoice" }).click();
  await expect(page).toHaveURL(/\/payments\/new/, { timeout: 30_000 });
  await page.getByLabel("Client", { exact: true }).selectOption({ label: client.name });
  await page.getByLabel("What the invoice is for").fill("VAT advice for November");
  await page.getByLabel("Amount before VAT (AED)").fill("3,500");
  await expect(page.getByTestId("invoice-total")).toContainText("AED 3,675");
  await page.getByRole("button", { name: "Save and check" }).click();

  // saved as "to raise": it has no number yet and nothing went to the client
  await expect(page).toHaveURL(/\/payments\/[0-9a-f-]{36}\?saved=1/, { timeout: 30_000 });
  await expect(raiseButton(page)).toBeVisible();
  const id = /\/payments\/([0-9a-f-]{36})/.exec(page.url())?.[1] ?? "";
  const row = async () => (await testAdmin().from("invoices").select("status, invoice_no, trigger_event, amount_fils, vat_fils, total_fils").eq("id", id).single()).data;
  expect(await row()).toEqual({ status: "to_raise", invoice_no: null, trigger_event: "manual", amount_fils: 350_000, vat_fils: 17_500, total_fils: 367_500 });

  // it can be saved as a PDF already: a draft, from the invoice and from the Payments list
  const [draft] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Save draft PDF" }).click()]);
  expect(draft.suggestedFilename()).toMatch(/^Draft invoice .*Own Invoice LLC.*\.pdf$/);
  expect(readFileSync(await draft.path()).subarray(0, 5).toString()).toBe("%PDF-");
  await page.goto("/payments?filter=all");
  const inList = page.getByRole("row").filter({ hasText: client.name }).getByRole("link", { name: "Save draft as PDF" });
  const [again] = await Promise.all([page.waitForEvent("download"), inList.click()]);
  expect(again.suggestedFilename()).toMatch(/\.pdf$/);
  await page.goto(`/payments/${id}`);

  await page.getByRole("link", { name: "Change" }).click();
  await page.getByLabel("Amount before VAT (AED)").fill("4000");
  await page.getByRole("button", { name: "Save and check" }).click();
  await expect(page).toHaveURL(/\/payments\/[0-9a-f-]{36}\?saved=1/, { timeout: 30_000 });
  expect(await row()).toMatchObject({ status: "to_raise", invoice_no: null, total_fils: 420_000 });
});

/**
 * Phase 6: proposals through the real screens. The brief's tests:
 * - build CT return + 4 VAT returns at AED 5,000 + 4 × 1,500 → subtotal 11,000, VAT 550, total 11,550;
 * - a fee under the minimum forces approval;
 * - accepting creates the tasks, repeats and invoice records;
 * - a sent proposal 15 or more days old shows on the slip board (works with demo data of any age).
 * Plus the builder's other steps: a bundle, a new client saved to Clients, editing a scope line,
 * the document details, the PDF and PowerPoint in the approved design, and "Renew"; and a CT
 * return filing proposal (its own 14 pages, locked once sent). Every proposal is for a [TEST] client (archived when the run ends).
 * Needs .env.local and `npm run seed` (minimum fee for approval: AED 1,000).
 */
import { expect, test, type Browser, type Page } from "@playwright/test";
import { logIn, supabaseConfigured } from "./helpers";
import { addDays, daysBetween, dubaiToday, isoDate } from "../lib/tax-rules/dates";
import { createTestClient, testAdmin, testName } from "./test-data";

test.skip(!supabaseConfigured, "Supabase is not configured in .env.local");

async function as(browser: Browser, who: "staff1" | "head" | "admin"): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  page.on("dialog", (d) => void d.accept());
  await logIn(page, who);
  return page;
}

const proposalId = (page: Page) => /\/proposals\/([0-9a-f-]{36})/.exec(page.url())?.[1] ?? "";

/**
 * A client whose last periods have ended with their returns not yet due, on whatever day the
 * test runs: the financial year ended two months ago (CT return due in 7 months), and VAT is
 * monthly (last month's return is due on the 28th of this month).
 */
function periodsNotYetDue(): { fyeMonth: number; fyeDay: number; vatDue: boolean } {
  const dubai = new Date(Date.now() + 4 * 3600 * 1000); // UTC+4
  const y = dubai.getUTCFullYear();
  const m = dubai.getUTCMonth() + 1;
  const fyeMonth = ((m - 3 + 12) % 12) + 1;
  const fyeYear = fyeMonth > m ? y - 1 : y;
  const fyeDay = new Date(Date.UTC(fyeYear, fyeMonth, 0)).getUTCDate(); // that month's last day
  return { fyeMonth, fyeDay, vatDue: dubai.getUTCDate() <= 28 };
}

test("CT return + 4 VAT returns from the bundle: 11,000 + VAT 550 = 11,550; edit the scope, document details, PDF + PowerPoint, send, accept → tasks, repeats, invoices; renew", async ({ browser }) => {
  test.setTimeout(180_000);
  const due = periodsNotYetDue();
  const client = await createTestClient("Proposal Client LLC", {
    vat_tax_period: "monthly",
    vat_period_start_month: 1,
    financial_year_end_month: due.fyeMonth,
    financial_year_end_day: due.fyeDay,
    address: "Office 12, Demo Tower, Dubai",
  });
  await testAdmin().from("client_contacts").insert({ client_id: client.id, name: "Amina Test", email: `proposal-${Date.now()}@example.test`, is_primary: true });

  const page = await as(browser, "staff1");
  await page.goto("/proposals/new");
  await page.getByLabel("Client", { exact: true }).selectOption({ label: client.name });
  await page.getByRole("button", { name: "+ CT return + 4 VAT returns" }).click();
  const rows = page.locator("tr", { has: page.getByLabel("Fee in AED") });
  await expect(rows).toHaveCount(2);
  for (const row of await rows.all()) {
    const vat = /VAT/i.test(await row.getByLabel("Description").inputValue());
    if (vat) await expect(row.getByLabel("Quantity")).toHaveValue("4");
    await row.getByLabel("Fee in AED").fill(vat ? "1,500" : "5,000");
  }
  await page.getByLabel("Payment term").selectOption({ label: "On submission" });
  await page.getByRole("button", { name: "Save and preview" }).click();
  await expect(page).toHaveURL(/\/proposals\/[0-9a-f-]{36}/, { timeout: 30_000 });
  const id = proposalId(page);

  // the totals: fees before VAT, VAT 5%, total
  await expect(page.locator("tr", { hasText: "Fees before VAT" })).toContainText("AED 11,000");
  await expect(page.locator("tr", { hasText: "VAT 5%" })).toContainText("AED 550");
  await expect(page.locator("tr", { hasText: "Total (AED)" })).toContainText("AED 11,550");
  await expect(page.getByText(/FA-TAX-\d{4}-\d{4,}/).first()).toBeVisible();

  // the scope: one step a line (the approved design's letter and terms are fixed, so no opening or closing here)
  await expect(page.getByLabel("Opening")).toHaveCount(0);
  await page.getByLabel(/^Scope: /).first().fill("Preparing the return from your records (test).\nFiling it on EmaraTax.");
  await page.getByRole("button", { name: "Save wording" }).click();
  await expect(page.getByText("Wording saved. Download the PDF to check it.")).toBeVisible();

  // the document details: nothing to download until they are filled in
  await expect(page.getByRole("button", { name: "Download PDF" })).toBeDisabled();
  await page.getByLabel("Licence authority").fill("Test Licensing Authority");
  await page.getByLabel("Licence number").fill("TEST-LICENCE");
  await page.getByLabel("Business activities").fill("General Trading");
  await page.getByLabel("Signed by").fill("Test Signatory");
  await page.getByLabel("Their title").fill("Partner");
  await page.getByRole("button", { name: "Save document details" }).click();
  await expect(page.getByText("Document details saved.")).toBeVisible({ timeout: 30_000 });
  await page.reload();

  // the PDF and the PowerPoint in the approved design (CT and VAT together: "Tax Proposal")
  await expect(page.getByRole("link", { name: "Preview PDF" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Download PDF" })).toHaveAttribute("href", `/api/proposals/${id}/pdf`);
  const pdf = await page.request.get(`/api/proposals/${id}/pdf`);
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()["content-disposition"]).toContain(encodeURIComponent(`Tax Proposal - ${client.name}.pdf`));
  const bytes = (await pdf.body()).toString("latin1");
  expect(bytes.startsWith("%PDF")).toBe(true);
  const boxes = bytes.match(/\/MediaBox\s*\[[^\]]*\]/g) ?? [];
  expect(boxes.length).toBeGreaterThan(10);
  expect(boxes.every((b) => /\[\s*0\s+0\s+960\s+540\s*\]/.test(b))).toBe(true);
  const pptx = await page.request.get(`/api/proposals/${id}/pptx`);
  expect(pptx.status()).toBe(200);
  expect((await pptx.body()).subarray(0, 2).toString("latin1")).toBe("PK");

  // no fee under the minimum: it goes straight to the client
  await expect(page.getByRole("button", { name: "Send for approval" })).toHaveCount(0);
  await page.getByRole("button", { name: "Send to client" }).click();
  await expect(page.getByText(/^Marked as sent\./)).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Client accepted" }).click();
  await expect(page.getByText(/^Accepted: tasks, repeats and invoice records are set up/)).toBeVisible({ timeout: 30_000 });

  // what accepting set up, in the database
  const db = testAdmin();
  // the periods that have ended with their returns not yet due get their tasks now, linked to the repeats
  const tasks = await db.from("tasks").select("recurrence_id, legal_deadline, service:services(code)").eq("client_id", client.id);
  const codes = (tasks.data ?? []).map((t) => (t.service as unknown as { code: string }).code).sort();
  expect(codes).toEqual(due.vatDue ? ["CT-1.4", "VAT-2.4"] : ["CT-1.4"]);
  expect((tasks.data ?? []).every((t) => t.recurrence_id !== null && t.legal_deadline !== null)).toBe(true);
  const repeats = await db.from("recurrences").select("frequency, service:services(code)").eq("client_id", client.id).eq("active", true);
  expect((repeats.data ?? []).map((r) => `${(r.service as unknown as { code: string }).code} ${r.frequency}`).sort()).toEqual(["CT-1.4 yearly", "VAT-2.4 monthly"]);
  const invoices = await db.from("invoices").select("amount_fils, status, trigger_event").eq("proposal_id", id);
  // on submission: one invoice record per filing (1 CT return + 4 VAT returns), waiting for it
  expect(invoices.data).toHaveLength(5);
  expect((invoices.data ?? []).reduce((s, i) => s + Number(i.amount_fils), 0)).toBe(1_100_000);
  expect((invoices.data ?? []).every((i) => i.status === "to_raise" && i.trigger_event === "filed")).toBe(true);
  const checklist = await db.from("email_outbox").select("status").eq("client_id", client.id).eq("template_key", "document_checklist");
  expect((checklist.data ?? []).length).toBeGreaterThanOrEqual(1);

  // renewals: next year's draft from this one
  await page.getByRole("button", { name: "Renew for next year" }).click();
  await expect.poll(async () => (await db.from("proposals").select("status").eq("renewed_from_id", id)).data?.map((r) => r.status)).toEqual(["draft"]);
  await page.context().close();
});

test("a CT return filing proposal: fill in the document details, download the PDF and the PowerPoint, send; then they are locked", async ({ browser }) => {
  test.setTimeout(120_000);
  const db = testAdmin();
  const client = await createTestClient("Design Client LLC", { trade_license_no: "TEST-12345", address: "Office 1, Demo Tower, Dubai" });
  const service = await db.from("services").select("id").eq("code", "CT-1.4").single();
  const created = await db
    .from("proposals")
    .insert({ client_id: client.id, payment_term: "advance_100", vat_rate_bp: 500, valid_until: addDays(dubaiToday(), 30) })
    .select("id")
    .single();
  const id = String(created.data?.id);
  await db.from("proposal_lines").insert({ proposal_id: id, service_id: service.data?.id, description: `CIT Filing of ${client.name}`, quantity: 1, unit_fee_fils: 300_000, line_total_fils: 300_000, sort_order: 0 });

  const page = await as(browser, "staff1");
  await page.goto(`/proposals/${id}`);
  // the approved design instead of the A4 preview and the wording; nothing to download until it is filled in
  await expect(page.getByRole("heading", { name: "Document details" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save wording" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Preview PDF" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Download PDF" })).toBeDisabled();
  await expect(page.getByText(/Fill in: Licence authority, Business activities/)).toBeVisible();
  await expect(page.getByLabel("Licence number")).toHaveValue("TEST-12345");
  await expect(page.getByLabel("Licence authority")).toHaveAttribute("data-empty", "true");

  await page.getByLabel("Licence authority").fill("Test Licensing Authority");
  await page.getByLabel("Business activities").fill("General Trading");
  await page.getByLabel("Signed by").fill("Test Signatory");
  await page.getByLabel("Their title").fill("Partner");
  await page.getByRole("button", { name: "Save document details" }).click();
  await expect(page.getByText("Document details saved.")).toBeVisible({ timeout: 30_000 });
  await page.reload();

  // the two files, named after the client
  const fileName = `CT Filing Proposal - ${client.name}`;
  await expect(page.getByRole("link", { name: "Download PDF" })).toHaveAttribute("href", `/api/proposals/${id}/pdf`);
  const pdf = await page.request.get(`/api/proposals/${id}/pdf`);
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()["content-type"]).toBe("application/pdf");
  expect(pdf.headers()["content-disposition"]).toContain(encodeURIComponent(`${fileName}.pdf`));
  const bytes = (await pdf.body()).toString("latin1");
  expect(bytes.startsWith("%PDF")).toBe(true);
  expect(bytes.match(/\/MediaBox\s*\[\s*0\s+0\s+960\s+540\s*\]/g)?.length).toBe(14);
  const pptx = await page.request.get(`/api/proposals/${id}/pptx`);
  expect(pptx.status()).toBe(200);
  expect(pptx.headers()["content-type"]).toBe("application/vnd.openxmlformats-officedocument.presentationml.presentation");
  expect(pptx.headers()["content-disposition"]).toContain(encodeURIComponent(`${fileName}.pptx`));
  expect((await pptx.body()).subarray(0, 2).toString("latin1")).toBe("PK");

  // sending saves what the files print, and nothing changes after that (no contact here, so no email)
  await page.getByRole("button", { name: "Send to client" }).click();
  await expect(page.getByText(/^Marked as sent/)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Locked once sent: this is what the client received.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save document details" })).toHaveCount(0);
  const saved = await db.from("proposals").select("status, letter_ref, letter_date, licence_authority, tax_year").eq("id", id).single();
  expect(saved.data).toMatchObject({ status: "sent", licence_authority: "Test Licensing Authority", letter_date: dubaiToday() });
  expect(saved.data?.letter_ref).toMatch(/^FinApt\/Tax\/\d{4}\/\d{4}$/);
  const change = await db.from("proposals").update({ licence_no: "CHANGED" }).eq("id", id);
  expect(change.error?.message).toMatch(/can't change after it has been sent/);
  await expect(page.getByRole("link", { name: "Download PowerPoint" })).toBeVisible();
  await page.context().close();
});

test("a fee under the minimum (AED 1,000) can't be sent until the Head approves it", async ({ browser }) => {
  test.setTimeout(120_000);
  const client = await createTestClient("Approval Client LLC");
  const staff = await as(browser, "staff1");
  await staff.goto("/proposals/new");
  await staff.getByLabel("Client", { exact: true }).selectOption({ label: client.name });
  await staff.getByLabel(/^VAT-2\.2 /).check();
  await staff.getByLabel("Fee in AED").first().fill("500");
  await staff.getByRole("button", { name: "Save and preview" }).click();
  await expect(staff).toHaveURL(/\/proposals\/[0-9a-f-]{36}/, { timeout: 30_000 });
  const url = staff.url();

  await expect(staff.getByRole("button", { name: "Send to client" })).toHaveCount(0);
  await staff.getByRole("button", { name: "Send for approval" }).click();
  await expect(staff.getByText("Sent to the Head of department for approval.")).toBeVisible();
  await expect(staff.getByRole("button", { name: "Approve" })).toHaveCount(0); // staff can't approve

  // the Head finds it in the Team approvals queue and approves it there
  const head = await as(browser, "head");
  await head.goto("/team");
  const queued = head.getByTestId("approvals-queue").getByRole("listitem").filter({ hasText: client.name });
  await expect(queued).toContainText("A fee is below the minimum", { timeout: 60_000 });
  await queued.getByRole("link").click();
  await expect(head).toHaveURL(url, { timeout: 30_000 });
  await head.getByRole("button", { name: "Approve" }).click();
  await expect(head.getByText("Approved. The proposal can now be sent.")).toBeVisible();
  await head.goto("/team");
  await expect(head.getByRole("heading", { name: /^Approvals queue/ })).toBeVisible({ timeout: 60_000 });
  await expect(head.getByTestId("approvals-queue").getByRole("listitem").filter({ hasText: client.name })).toHaveCount(0);

  await staff.reload();
  await expect(staff.getByRole("button", { name: "Send to client" })).toBeVisible();
  await staff.context().close();
  await head.context().close();
});

test("a new client added in the proposal is saved to Clients", async ({ browser }) => {
  const page = await as(browser, "staff1");
  const name = testName("New From Proposal LLC");
  await page.goto("/proposals/new");
  await page.getByLabel("New client (saved to Clients)").check();
  await page.getByLabel("Legal name").fill(name);
  await page.getByLabel("Address").fill("Unit 3, Demo Street, Sharjah");
  await page.getByLabel(/^VAT-2\.1 /).check();
  await page.getByLabel("Fee in AED").first().fill("3,500");
  await page.getByRole("button", { name: "Save and preview" }).click();
  await expect(page).toHaveURL(/\/proposals\/[0-9a-f-]{36}/, { timeout: 30_000 });
  const saved = await testAdmin().from("clients").select("id, address").eq("legal_name", name);
  expect(saved.data).toHaveLength(1);
  expect(saved.data?.[0]?.address).toBe("Unit 3, Demo Street, Sharjah");
  await page.context().close();
});

test("a proposal sent 15 or more days ago with no reply is on the slip board, with its real age", async ({ browser }) => {
  // The seed sends it 15 days before the day the demo data is loaded, so on later days it is older:
  // work out its age from the stored date, the same way the app does (date part of sent_at, Dubai today).
  const admin = testAdmin();
  const { data: zenith } = await admin.from("clients").select("id").eq("legal_name", "Zenith Fitness Clubs LLC").is("archived_at", null).single();
  const { data: sent } = await admin.from("proposals").select("sent_at").eq("client_id", zenith?.id ?? "").eq("status", "sent").is("archived_at", null);
  expect(sent, "Zenith has one sent proposal in the demo data").toHaveLength(1);
  const days = daysBetween(isoDate(String(sent?.[0]?.sent_at).slice(0, 10)), dubaiToday());
  expect(days).toBeGreaterThanOrEqual(15);

  const page = await as(browser, "head");
  await page.goto("/dashboard/slip?scope=everyone");
  const row = page.locator("main li").filter({ hasText: "Zenith Fitness Clubs LLC" }).filter({ hasText: "no reply" });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(`Proposal sent ${days} days ago, no reply`);
  await page.context().close();
});

test("the minimum fee for approval is a setting: the Head sees it, only an Admin changes it (Staff can't see it)", async ({ browser }) => {
  test.setTimeout(120_000);
  const staff = await as(browser, "staff1");
  await staff.goto("/settings/approval");
  await expect(staff.getByTestId("no-access")).toBeVisible();
  await staff.context().close();

  // the Head of department decides the figure and sees it, but has nothing to change it with
  const head = await as(browser, "head");
  await head.goto("/settings/approval");
  await expect(head.getByTestId("min-fee-now")).toContainText("Now: AED 1,000"); // the demo seed's figure
  await expect(head.getByTestId("min-fee-setting").getByLabel("Value")).toHaveCount(0);
  await expect(head.getByTestId("min-fee-setting")).toContainText("You decide the figure; an Admin enters it");
  await head.goto("/settings/general");
  await expect(head.getByTestId("no-access")).toBeVisible();
  await head.context().close();

  // the Admin enters it
  const admin = await as(browser, "admin");
  try {
    await admin.goto("/settings/general");
    const row = admin.locator("li", { hasText: "Minimum fee before Head approval (AED)" });
    await row.getByLabel("Value").fill("1,250");
    await row.getByRole("button", { name: "Save" }).click();
    await expect(row.getByText("Saved")).toBeVisible();
    await admin.goto("/settings/approval");
    await expect(admin.getByTestId("min-fee-now")).toContainText("Now: AED 1,250");
  } finally {
    // put the demo seed's figure back (AED 1,000)
    await testAdmin().from("settings").update({ value: 100_000 }).eq("key", "min_fee_for_approval_fils");
    await admin.context().close();
  }
});

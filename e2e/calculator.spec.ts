/**
 * Phase 8: the calculator from calculator/ inside the app, through the real screens.
 * 1. The "must stay the same" results, uploaded on the quick calculators: corporate tax
 *    (/calculator/ct) and VAT (/calculator/vat), two different calculators since 10 Dec 2026.
 * 2. The calculator opened from a CT return task: "from client record", a reason for every
 *    change, versions, send back with a comment, approval by the reviewer, the figures back on
 *    the task, "Mark filed" only after approval, and "Save to client record".
 * Every record it makes belongs to a [TEST] client and is archived when the run ends.
 * Needs .env.local, `npm run db:push` and `npm run seed`.
 */
import { join } from "node:path";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { expect, test, type Browser, type Page } from "@playwright/test";
import * as XLSX from "xlsx";
import { logIn, supabaseConfigured } from "./helpers";
import { createTestClient, testAdmin } from "./test-data";
import { TB_ROWS, tbWorkbook } from "../tests/calculator/fixtures/tb-vat-tax-lines";

test.skip(!supabaseConfigured, "Supabase is not configured in .env.local");

const FIX = join(__dirname, "..", "tests", "calculator", "fixtures");
const DESERT = ["Desert_Star_Company_Records_FY2025.xlsx", "Independent_Auditors_Report.pdf", "Director_Confirmation.pdf", "VAT_Reconciliation_Note.pdf"].map((n) => join(FIX, "desert-star", n));
const HARBOUR = ["Harbourline_FY2025_Company_Records.xlsx", "Harbourline_Auditors_Report.pdf", "Harbourline_Director_Confirmation.pdf", "Harbourline_VAT_Reconciliation.pdf"].map((n) => join(FIX, "harbourline", n));

const taxFigure = (page: Page) => page.getByTestId("tax-figure");

const HEADING = { ct: "Corporate tax calculator", vat: "VAT return calculator" } as const;

async function quickCalculator(page: Page, kind: "ct" | "vat" = "ct") {
  await page.goto(`/calculator/${kind}`);
  // the dev server compiles the page on its first visit
  await expect(page.getByRole("heading", { name: HEADING[kind] })).toBeVisible({ timeout: 60_000 });
}

async function upload(page: Page, files: string[]) {
  await page.setInputFiles("[data-testid=file-input]", files);
}

/** A trial balance in US dollars with a profit of USD 500,000 (the calculator's own check). */
function usdTrialBalance(): string {
  const rows = [["Trial balance FY2025 – amounts in USD"], [], ["Account", "Debit", "Credit"], ["Sales revenue", 0, 1000000], ["Cost of sales", 400000, 0], ["Salaries", 100000, 0], ["Cash at bank", 500000, 0], ["Total", 1000000, 1000000]];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), "Trial Balance");
  const file = join(mkdtempSync(join(tmpdir(), "finapt-calc-")), "tb-usd.xlsx");
  writeFileSync(file, XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer);
  return file;
}

/** The demo trial balance with VAT and tax accounts in it (and, if asked, a VAT summary sheet). */
function taxLinesTrialBalance(name: string, options: { unclear?: boolean } = {}): string {
  const rows = options.unclear
    ? // one money column, all positive: nobody can tell debit from credit
      [["Demo Gulf Trading LLC"], ["Accounts"], [], ["Code", "Account", "AED"], ...TB_ROWS.slice(4).map((r) => [r[0] ?? null, r[1] ?? null, Number(r[2] ?? r[3])])]
    : TB_ROWS;
  const wb = tbWorkbook(rows as typeof TB_ROWS, options.unclear ? "Accounts" : undefined);
  const file = join(mkdtempSync(join(tmpdir(), "finapt-calc-")), name);
  writeFileSync(file, XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer);
  return file;
}

test.describe("a trial balance with VAT and tax accounts (demo figures)", () => {
  test.beforeEach(async ({ page }) => {
    await logIn(page, "staff1");
  });

  test("Corporate tax AED 33,120: only entertainment and corporate tax are added back, the VAT lines show “no CT effect”, and Change opens the line", async ({ page }) => {
    await quickCalculator(page);
    await upload(page, [taxLinesTrialBalance("tb-tax-lines.xlsx")]);
    await expect(taxFigure(page)).toHaveText("AED 33,120", { timeout: 20_000 });
    const working = page.locator("#computation");
    await expect(working.getByText("Profit after corporate tax")).toBeVisible();
    await expect(working.getByText(/^Corporate Tax expense – not deductible — Corporate tax expense/)).toBeVisible();
    const nothing = page.getByTestId("no-effect-lines");
    await expect(nothing.getByText("Balance sheet – no CT effect")).toHaveCount(4);
    await expect(nothing.getByText("Non-recoverable VAT – part of the expense, deductible")).toBeVisible();
    await expect(nothing.getByText("Excise tax – business cost, deductible")).toBeVisible();

    await working.getByRole("button", { name: "Change how Client entertainment is treated" }).click();
    await expect(page.getByLabel("Category for Client entertainment")).toBeFocused();
  });

  test("the same file in the VAT calculator is never read as VAT: it says so and links to Corporate tax", async ({ page }) => {
    await quickCalculator(page, "vat");
    await upload(page, [taxLinesTrialBalance("tb-tax-lines.xlsx")]);
    const note = page.getByTestId("wrong-calculator");
    await expect(note).toContainText("it is for Corporate Tax, not VAT", { timeout: 20_000 });
    await expect(note.getByRole("link", { name: "Open the Corporate tax calculator" })).toHaveAttribute("href", "/calculator/ct");
  });

  test("a file that isn't clear: asks “trial balance or VAT register?” and reads nothing until answered", async ({ page }) => {
    await quickCalculator(page);
    await upload(page, [taxLinesTrialBalance("accounts.xlsx", { unclear: true })]);
    const ask = page.getByTestId("which-type");
    await expect(ask).toContainText("Is this a trial balance (Corporate Tax) or a VAT register?", { timeout: 20_000 });
    await ask.getByRole("button", { name: "VAT register" }).click();
    await expect(ask).toHaveCount(0);
    await expect(page.getByText(/You chose “VAT”, but this file has none/)).toBeVisible();
  });
});

test.describe("the results stay the same after the move (quick calculator)", () => {
  test.beforeEach(async ({ page }) => {
    await logIn(page, "staff1");
  });

  test("Al Noor: CT AED 44,010, and AED 46,260 after “No evidence” on consultancy", async ({ page }) => {
    await quickCalculator(page);
    await upload(page, [join(FIX, "Test_Al_Noor_Trading_FY2025.xlsx")]);
    await expect(taxFigure(page)).toHaveText("AED 44,010", { timeout: 20_000 });
    await page.getByLabel("Supporting evidence?").first().selectOption("none");
    await expect(taxFigure(page)).toHaveText("AED 46,260");
  });

  test("Desert Star test pack: CT AED 17,550; SBR elected with both questions answered: AED 0; the client name is never filled in by itself", async ({ page }) => {
    await quickCalculator(page);
    await upload(page, [join(FIX, "UAE_Corporate_Tax_Test_Pack_2025.xlsx")]);
    await expect(taxFigure(page)).toHaveText("AED 17,550", { timeout: 20_000 });
    // the corporate tax calculator shows corporate tax only: no VAT return section
    await expect(page.locator("#vat")).toHaveCount(0);
    // safety rule: a name from the file is only offered
    await expect(page.locator('#profile input[placeholder="Type the client name"]')).toHaveValue("");
    await page.getByRole("button", { name: /Use “Desert Star Office Supplies LLC” from the file/ }).click();
    await expect(page.locator('#profile input[placeholder="Type the client name"]')).toHaveValue("Desert Star Office Supplies LLC");

    const pick = (label: string, value: string) => page.getByLabel(label, { exact: false }).first().selectOption(value);
    await pick("Small Business Relief elected?", "yes");
    await expect(taxFigure(page)).toHaveText("AED 17,550");
    await pick("All earlier periods had revenue", "yes");
    await page.getByLabel("Not part of a group").check();
    await expect(taxFigure(page)).toHaveText("AED 0");
  });

  test("the same test pack in the VAT calculator: VAT payable AED 44,500; its own sections, no corporate tax", async ({ page }) => {
    await quickCalculator(page, "vat");
    await upload(page, [join(FIX, "UAE_Corporate_Tax_Test_Pack_2025.xlsx")]);
    await expect(taxFigure(page)).toHaveText("AED 44,500.00", { timeout: 20_000 });
    await expect(page.getByText("VAT payable", { exact: true })).toBeVisible();
    await expect(page.locator("#vat .stat.main .stat-value")).toHaveText("AED 44,500.00");
    // its own sections: the period instead of the company profile, and no corporate tax computation
    for (const id of ["#upload", "#return-details", "#vat", "#flags", "#settings"]) await expect(page.locator(id)).toHaveCount(1);
    for (const id of ["#profile", "#accounts", "#computation", "#deadlines"]) await expect(page.locator(id)).toHaveCount(0);
    // the same safety rule: the name from the file is only offered
    const name = page.locator('#return-details input[placeholder="Type the client name"]');
    await expect(name).toHaveValue("");
    await page.getByRole("button", { name: /Use “Desert Star Office Supplies LLC” from the file/ }).click();
    await expect(name).toHaveValue("Desert Star Office Supplies LLC");
    // only the VAT settings
    await expect(page.locator('#settings tr[data-setting="rate"]')).toHaveCount(0);
    await expect(page.locator("#settings")).toContainText("vat.rate.standard");
    // and a way to the other calculator
    await page.getByRole("link", { name: "Switch to the corporate tax calculator" }).click();
    await expect(page.getByRole("heading", { name: HEADING.ct })).toBeVisible({ timeout: 60_000 });
  });

  test("VAT pack Q3 2026: payable AED 6,500 (output 40,000, input 33,500, blocked 6,500, held 400)", async ({ page }) => {
    await quickCalculator(page, "vat");
    await upload(page, [join(FIX, "VAT_Test_Pack_Q3_2026.xlsx")]);
    await expect(taxFigure(page)).toContainText("6,500.00", { timeout: 20_000 });
    const vat = page.locator("#vat");
    await expect(vat.locator(".stat", { hasText: "Output VAT (Box 8)" }).locator(".stat-value")).toHaveText("40,000.00");
    await expect(vat.locator(".stat", { hasText: "Input VAT recoverable (Box 11)" }).locator(".stat-value")).toHaveText("33,500.00");
    await expect(vat.locator(".stat", { hasText: "Input VAT blocked · held" }).locator(".stat-value")).toHaveText("6,500.00 · 400.00");
    // the period end in the file is offered; once taken, the VAT rate is the one in force on that day
    await page.getByRole("button", { name: "Use 30 Sep 2026 from the file" }).click();
    await expect(page.locator("#settings")).toContainText("for the period ending 30 Sep 2026.");
    await expect(page.getByRole("button", { name: /^Show all/ })).toHaveCount(0);
  });

  test("desert-star folder: SBR applied → CT AED 0, AED 4,140 with SBR off; no conflicts", async ({ page }) => {
    await quickCalculator(page);
    await upload(page, DESERT);
    await expect(page.locator(".file-row")).toHaveCount(4, { timeout: 30_000 });
    await expect(taxFigure(page)).toHaveText("AED 0", { timeout: 30_000 });
    await expect(page.getByLabel("Small Business Relief elected?", { exact: true }).first()).toHaveValue("yes");
    await expect(page.locator("li.flag", { hasText: "documents disagree" })).toHaveCount(0);
    await page.getByLabel("Small Business Relief elected?", { exact: true }).first().selectOption("no");
    await expect(taxFigure(page)).toHaveText("AED 4,140");
  });

  test("harbourline folder: CT AED 62,910; foreign branch Yes, certificates No, ownership change Yes; no conflicts", async ({ page }) => {
    await quickCalculator(page);
    await upload(page, HARBOUR);
    await expect(page.locator(".file-row")).toHaveCount(4, { timeout: 30_000 });
    await expect(taxFigure(page)).toHaveText("AED 62,910", { timeout: 30_000 });
    const val = (label: string) => page.getByLabel(label, { exact: true }).first();
    await expect(val("Foreign income or a foreign branch?")).toHaveValue("yes");
    await expect(val("Foreign tax certificates held?")).toHaveValue("no");
    await expect(val("Did ownership change this period?")).toHaveValue("yes");
    await expect(page.locator("li.flag", { hasText: "documents disagree" })).toHaveCount(0);
  });

  test("a trial balance in USD with profit USD 500,000: AED 1,836,250 → CT AED 131,513", async ({ page }) => {
    await quickCalculator(page);
    await upload(page, [usdTrialBalance()]);
    await expect(page.locator("[data-testid=currency-bar] select")).toHaveValue("USD", { timeout: 20_000 });
    await expect(taxFigure(page)).toHaveText("AED 131,513");
    await expect(page.locator("#computation")).toContainText("1,836,250");
  });

  test("the calculator's own export is refused as an input; the tax figures come from tax rules; Pillar Two is on hold", async ({ page }) => {
    // the choice page: two calculators, and Pillar Two on hold
    await page.goto("/calculator");
    await expect(page.getByRole("heading", { name: "Calculators" })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId("pillar-two-card")).toContainText("Planned. On hold while Pillar Two is under review.");
    await page.getByTestId("calculator-ct").click();
    await expect(page.getByRole("heading", { name: HEADING.ct })).toBeVisible({ timeout: 60_000 });
    await upload(page, [join(FIX, "Test_Al_Noor_Trading_FY2025.xlsx")]);
    await expect(taxFigure(page)).toHaveText("AED 44,010", { timeout: 20_000 });
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export Excel" }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/^CT-/);
    const saved = join(mkdtempSync(join(tmpdir(), "finapt-calc-")), file.suggestedFilename());
    await file.saveAs(saved);
    await upload(page, [saved]);
    await expect(page.getByRole("status").filter({ hasText: "This is a calculator export, not client accounts" })).toBeVisible();
    await expect(page.locator(".file-row")).toHaveCount(1);

    await page.locator("#settings").getByRole("button", { name: /Show all 40 settings/ }).click();
    const rate = page.locator('#settings tr[data-setting="rate"]');
    await expect(rate).toContainText("ct.rate.standard");
    // the tax team's answers (8 Dec 2026): the waiver now has its reference; the audit threshold is still to check
    const waiver = page.locator('#settings tr[data-setting="deadlines.waiverMonths"]');
    await expect(waiver).toContainText("FTA Public Clarification CTP006");
    await expect(waiver).toContainText("not yet confirmed");
    await expect(page.locator('#settings tr[data-setting="auditRevenueThreshold"]')).toContainText("check reference");
  });
});

async function pageFor(browser: Browser, who: "staff1" | "staff2" | "head") {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await logIn(page, who);
  return page;
}

test("a CT return: from the client record, reasons, versions, sent back, approved by the reviewer, figures on the task, then Filed", async ({ browser }) => {
  test.setTimeout(240_000);
  const client = await createTestClient("Desert Star Calc LLC", { client_type: "mainland" });

  // the preparer (Priya) creates the CT return task with Yousef as reviewer
  const prep = await pageFor(browser, "staff1");
  await prep.goto("/tasks/new");
  await prep.getByLabel("Client").selectOption({ label: client.name });
  await prep.getByLabel("Service").selectOption({ label: "CT-1.4 CT Return Preparation & Filing" });
  await prep.getByLabel("End of the tax period").fill("2025-12-31");
  await prep.getByLabel("Reviewer").selectOption({ label: "Yousef Saleh" });
  await prep.getByRole("button", { name: "Create task" }).click();
  await expect(prep.getByText("Task created.")).toBeVisible({ timeout: 30_000 });
  const taskUrl = prep.url().replace(/\?.*$/, "");
  await expect(prep.getByTestId("filed-blocked")).toBeVisible();

  await prep.getByRole("link", { name: "Open calculator" }).first().click();
  // the dev server compiles the calculator page on its first visit
  await expect(prep.getByRole("heading", { name: "Corporate tax calculator" })).toBeVisible({ timeout: 60_000 });
  // the client record fills the profile, and says so
  await expect(prep.locator('#profile input[placeholder="Type the client name"]')).toHaveValue(client.name);
  await expect(prep.locator("#profile .pill.record").first()).toHaveText("from client record");

  await upload(prep, DESERT);
  await expect(prep.locator(".file-row")).toHaveCount(4, { timeout: 60_000 });
  await expect(taxFigure(prep)).toHaveText("AED 0", { timeout: 30_000 });
  await expect(prep.getByRole("status").filter({ hasText: "Kept with the client’s documents" })).toBeVisible({ timeout: 30_000 });

  // a change of category without a reason is refused
  const firstCategory = prep.locator("#accounts select.cat").first();
  const current = await firstCategory.inputValue();
  await firstCategory.selectOption(current === "normal_expense" ? "personal" : "normal_expense");
  await prep.getByRole("button", { name: "Save", exact: true }).click();
  await expect(prep.getByTestId("missing-reasons")).toBeVisible();
  await expect(prep.getByTestId("review-bar")).toContainText("Not saved yet");
  await expect(prep.getByTestId("calc-status")).toContainText("unsaved changes");
  // put it back (no change, no reason needed)
  await prep.locator("#accounts").getByRole("button", { name: "Reset to automatic" }).first().click();

  // the open MEDIUM flags are resolved with a note
  const openFlags = () => prep.locator('#flags li.flag[data-level="MEDIUM"]:not(.resolved), #flags li.flag[data-level="HIGH"]:not(.resolved)');
  for (let guard = 0; guard < 10 && (await openFlags().count()) > 0; guard++) {
    const flag = openFlags().first();
    await flag.getByRole("button", { name: "Mark resolved" }).click();
    await flag.getByLabel("How was it resolved? (required)").fill("Checked against the signed statements");
    await flag.getByRole("button", { name: "Save" }).click();
  }
  await expect(prep.getByTestId("not-final")).toHaveCount(0);

  await prep.getByRole("button", { name: "Save", exact: true }).click();
  await expect(prep.getByTestId("calc-status")).toContainText("version 1 · draft", { timeout: 30_000 });
  await prep.getByRole("button", { name: "Send for review" }).click();
  await expect(prep.getByTestId("calc-status")).toContainText("version 1 · in review", { timeout: 30_000 });

  // the Head sees it in the Team approvals queue, waiting for review
  const head = await pageFor(browser, "head");
  await head.goto("/team");
  const queued = head.getByTestId("approvals-queue").getByRole("listitem").filter({ hasText: client.name });
  await expect(queued).toContainText("CT calculation", { timeout: 60_000 });
  await expect(queued).toContainText("Waiting for review.");
  await head.context().close();

  // the reviewer sends it back with a comment
  const rev = await pageFor(browser, "staff2");
  await rev.goto(`${taskUrl}/calculator`);
  await rev.getByRole("button", { name: "Send back" }).click();
  await rev.getByLabel("What needs changing?").fill("Check the director's confirmation date");
  await rev.getByRole("button", { name: "Send back with this comment" }).click();
  await expect(rev.getByTestId("calc-status")).toContainText("version 1 · draft", { timeout: 30_000 });

  // the preparer sees the comment and sends it again
  await prep.reload();
  await expect(prep.getByTestId("review-comment")).toContainText("Check the director's confirmation date");
  await prep.getByRole("button", { name: "Send for review" }).click();
  await expect(prep.getByTestId("calc-status")).toContainText("in review", { timeout: 30_000 });

  // the reviewer approves: read-only from now on
  await rev.reload();
  await rev.getByRole("button", { name: "Approve" }).click();
  await expect(rev.getByTestId("calc-status")).toContainText("version 1 · approved", { timeout: 30_000 });
  // read-only: every answer inside the calculator is disabled
  await expect(rev.locator('#profile input[placeholder="Type the client name"]')).toBeDisabled();
  await expect(rev.locator("#accounts select.cat").first()).toBeDisabled();

  // the figures are back on the task, and it can now be marked Filed
  await prep.goto(taskUrl);
  const card = prep.getByTestId("task-calculation");
  await expect(card).toContainText("Corporate tax payable");
  await expect(card).toContainText(/payable\s*AED 0(?![\d.,])/);
  await expect(card.getByRole("link", { name: "Working papers (Excel)" })).toBeVisible();
  await expect(prep.getByTestId("filed-blocked")).toHaveCount(0);
  await expect(prep.getByRole("button", { name: "Mark filed" })).toBeEnabled();

  // "Save to client record" only saves what is ticked
  await prep.goto(`${taskUrl}/calculator`);
  await prep.getByRole("button", { name: "Save to client record" }).first().click();
  const offer = prep.getByTestId("record-offer");
  await offer.getByLabel(/Tax treatment/).check();
  await offer.getByRole("button", { name: "Save to client record" }).click();
  await expect(prep.getByRole("status").filter({ hasText: "Saved to the client record." })).toBeVisible({ timeout: 30_000 });
  const saved = await testAdmin().from("clients").select("tax_treatment, last_12m_revenue_fils").eq("id", client.id).single();
  expect(saved.data).toMatchObject({ tax_treatment: "sbr", last_12m_revenue_fils: null });

  await prep.context().close();
  await rev.context().close();
});

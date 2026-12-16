/** Phase 2: clients. Needs .env.local and `npm run seed`. */
import { expect, test } from "@playwright/test";
import { jsPDF } from "jspdf";
import * as XLSX from "xlsx";
import { fakeTrn, logIn, supabaseConfigured, TINY_PDF } from "./helpers";
import { createTestClient, testAdmin, testName } from "./test-data";

test.skip(!supabaseConfigured, "Supabase is not configured in .env.local");

test("add a client with Emirates ID, passport, MOA and AOA", async ({ page }) => {
  await logIn(page, "staff1");
  const name = testName("E2E Trading LLC");
  await page.goto("/clients/new");
  await page.getByLabel("Legal name").fill(name);
  await page.getByLabel("Trade licence expiry").fill("2027-06-30");
  await page.getByRole("button", { name: "Next: Identity" }).click();
  await page.getByLabel("Emirates ID number").fill("784-1990-1234567-1");
  await page.getByLabel("Emirates ID expiry").fill("2028-01-31");
  await page.getByLabel("Passport number").fill("N7654321");
  const pdf = { mimeType: "application/pdf", buffer: TINY_PDF };
  await page.getByLabel("Emirates ID copy").setInputFiles({ name: "eid.pdf", ...pdf });
  await page.getByLabel("Passport copy").setInputFiles({ name: "passport.pdf", ...pdf });
  await page.getByLabel("MOA (Memorandum of Association)").setInputFiles({ name: "moa.pdf", ...pdf });
  await page.getByLabel("AOA (Articles of Association)").setInputFiles({ name: "aoa.pdf", ...pdf });
  await page.getByRole("button", { name: "Next: Tax" }).click();
  await page.getByLabel("Corporate Tax TRN").fill(fakeTrn());
  for (const next of ["Contacts", "Group", "Services & plan"]) await page.getByRole("button", { name: `Next: ${next}` }).click();
  await page.getByRole("button", { name: "Add client" }).click();

  await expect(page.getByRole("heading", { level: 1 })).toHaveText(name, { timeout: 30_000 });
  // masked in Details and in "What changed"; the full number appears nowhere on the page
  await expect(page.getByText("784-****-****-71").first()).toBeVisible();
  await expect(page.getByText("1234567")).toHaveCount(0);
  await page.getByRole("link", { name: "Documents", exact: true }).click();
  // the Documents tab is read from the database: allow a slow connection, like the save above
  await expect(page.getByRole("link", { name: "Emirates ID", exact: true })).toBeVisible({ timeout: 30_000 });
  for (const doc of ["Passport", "MOA", "AOA"]) {
    await expect(page.getByRole("link", { name: doc, exact: true })).toBeVisible();
  }
});

test("upload a document with an expiry date", async ({ page }) => {
  const client = await createTestClient("Document Upload LLC");
  await logIn(page, "staff1");
  await page.goto(`/clients/${client.id}`);
  await page.getByRole("link", { name: "Documents", exact: true }).click();
  await page.getByLabel("Document type").selectOption("Trade License");
  await page.getByLabel("Expiry date (if it has one)").fill("2027-12-31");
  await page.getByLabel("File").setInputFiles({ name: "licence-2027.pdf", mimeType: "application/pdf", buffer: TINY_PDF });
  await page.getByRole("button", { name: "Upload" }).click();
  await expect(page.getByText("Uploaded.")).toBeVisible();
  await expect(page.getByText("Expires 31 Dec 2027").first()).toBeVisible();
});

test("import from Excel catches a duplicate TRN", async ({ page }) => {
  await logIn(page, "staff1");
  const dupTrn = "101200000000001"; // belongs to a demo client
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet([
      ["CLIENT NAME", "CLIENT TYPE", "TAX TREATMENT", "TAX YEAR", "CT TRN"],
      [testName("Import LLC"), "JURIDICAL PERSON", "SBR", "JAN - DEC", fakeTrn()],
      ["Copy Of Al Noor LLC", "JURIDICAL PERSON", "SBR", "JAN - DEC", dupTrn],
    ]),
    "CTR TY 24",
  );
  const bytes = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
  await page.goto("/clients/import");
  await page.getByLabel("Excel file").setInputFiles({ name: "Client_Record.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: bytes });
  await page.getByRole("button", { name: "Read the file" }).click();
  await page.getByRole("button", { name: "Preview" }).click();
  await expect(page.getByText(/already belongs to/)).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Import Copy Of Al Noor LLC" })).toBeDisabled();
  await page.getByRole("button", { name: "Import 1 client", exact: true }).click();
  await expect(page.getByText(/1 client imported\./)).toBeVisible({ timeout: 30_000 });
});

test("bring in the company's data: the template, filled in, sets up the clients, repeats and open work", async ({ page }) => {
  await logIn(page, "head");
  await page.goto("/clients/import");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Download the Excel template" }).click()]);
  const wb = XLSX.readFile(await download.path());
  expect(wb.SheetNames).toEqual(["Clients", "Open work", "How to fill this in", "Lists"]);

  // fill the team's two sheets in, as a person would
  const name = testName("Moved In LLC");
  const fill = (sheet: string, rows: Record<string, string>[]) => {
    const ws = wb.Sheets[sheet] as XLSX.WorkSheet;
    const headers = (XLSX.utils.sheet_to_json<string[]>(ws, { header: 1 })[0] ?? []) as string[];
    for (const key of rows.flatMap((r) => Object.keys(r))) expect(headers).toContain(key);
    XLSX.utils.sheet_add_aoa(ws, rows.map((r) => headers.map((h) => r[h] ?? null)), { origin: -1 });
  };
  fill("Clients", [{ "Client name": name, "Client type": "Juridical person", "Tax treatment": "Standard", "Corporate Tax TRN": fakeTrn(), "Tax year": "JAN - DEC", "Account owner": "Priya Nair", Services: "CT-1.4" }]);
  fill("Open work", [
    { "Client name": name, Service: "CT-1.2", "Work status": "Open", "Legal deadline": "31/03/2030" },
    { "Client name": name, Service: "CT-1.3", "Work status": "Finished" },
  ]);
  await page.getByLabel("Excel file").setInputFiles({ name: "our-clients.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer });
  await page.getByRole("button", { name: "Read the file" }).click();
  await page.getByRole("button", { name: "Preview" }).click();
  await expect(page.getByText("New: 1")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Import 1 client", exact: true }).click();
  await expect(page.getByText(/1 client imported\./)).toBeVisible({ timeout: 30_000 });

  const db = testAdmin();
  const { data: client } = await db.from("clients").select("id, owner:profiles!clients_owner_id_fkey(full_name)").eq("legal_name", name).single();
  expect(client?.owner).toEqual({ full_name: "Priya Nair" });
  const { data: repeats } = await db.from("recurrences").select("service:services(code)").eq("client_id", client?.id);
  expect(repeats).toEqual([{ service: { code: "CT-1.4" } }]);
  const { data: tasks } = await db.from("tasks").select("legal_deadline, service:services(code), assignee:profiles!tasks_assignee_id_fkey(full_name)").eq("client_id", client?.id);
  expect(tasks).toEqual([{ legal_deadline: "2030-03-31", service: { code: "CT-1.2" }, assignee: { full_name: "Priya Nair" } }]);
});

test("export the client list to Excel", async ({ page }) => {
  await logIn(page, "staff2");
  await page.goto("/clients");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Export to Excel" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^finapt-clients-\d{4}-\d{2}-\d{2}\.xlsx$/);
});

test("the Admin exports everything held about one client (data request); Staff can't", async ({ browser }) => {
  const client = await createTestClient("Data Request LLC", { address: "Office 3, Business Bay, Dubai, UAE" });
  const admin = await (await browser.newContext()).newPage();
  await logIn(admin, "admin");
  const res = await admin.request.get(`/api/clients/${client.id}/export`);
  expect(res.status()).toBe(200);
  const wb = XLSX.read(await res.body(), { type: "buffer" });
  expect(wb.SheetNames).toEqual(["Client", "Identity", "Contacts", "Documents", "Communication", "Tasks", "Proposals", "Invoices", "Payments"]);
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets.Client as XLSX.WorkSheet);
  expect(rows[0]?.legal_name).toBe(client.name);
  await admin.context().close();

  const staff = await (await browser.newContext()).newPage();
  await logIn(staff, "staff1");
  expect((await staff.request.get(`/api/clients/${client.id}/export`)).status()).toBe(403);
  await staff.context().close();
});

test("add a client with its services: the plan sets up the tasks and the repeating CT return", async ({ page }) => {
  await logIn(page, "staff1");
  const name = testName("Plan Trading LLC");
  await page.goto("/clients/new");
  await page.getByLabel("Legal name").fill(name);
  await page.getByRole("tab", { name: "Tax" }).click();
  await page.getByLabel("Financial year end: month").selectOption("3");
  await page.getByLabel("Financial year end: day").fill("31");
  await page.getByRole("tab", { name: "Services & plan" }).click();

  // Pillar Two is on hold: it is listed but can't be ticked
  await expect(page.getByRole("checkbox", { name: "P2-4.1 Pillar Two Applicability Assessment" })).toBeDisabled();
  await page.getByRole("checkbox", { name: "CT-1.4 Corporate Tax Return Preparation & Filing" }).check();
  await page.getByRole("checkbox", { name: "CT-1.1 Corporate Tax Registration" }).check();
  const incorporation = page.getByLabel("Date of incorporation");
  await expect(incorporation).toHaveAttribute("data-empty", "true"); // yellow until answered
  await incorporation.fill("2026-11-20");
  // the plan, before saving: 3 months after incorporation (a date that doesn't depend on today)
  const plan = page.getByRole("complementary", { name: "The plan" });
  await expect(plan.getByText("20 Feb 2027")).toBeVisible();
  await expect(plan.getByText("CT Return Preparation & Filing, every financial year")).toBeVisible();
  await page.getByRole("button", { name: "Add client" }).click();

  await expect(page.getByRole("heading", { level: 1 })).toHaveText(name, { timeout: 30_000 });
  await expect(page.getByText(/Plan set up:/)).toBeVisible();
  const db = testAdmin();
  const { data: client } = await db.from("clients").select("id").eq("legal_name", name).single();
  const { data: repeats } = await db.from("recurrences").select("frequency, service:services(code)").eq("client_id", client?.id);
  expect(repeats).toEqual([{ frequency: "yearly", service: { code: "CT-1.4" } }]);
  const { data: registration } = await db.from("tasks").select("event_date, legal_deadline, service:services!tasks_service_id_fkey!inner(code)").eq("client_id", client?.id).eq("service.code", "CT-1.1").single();
  expect(registration).toMatchObject({ event_date: "2026-11-20", legal_deadline: "2027-02-20" });
});

test("'Send a proposal first' opens the proposal builder with the services ticked", async ({ page }) => {
  await logIn(page, "staff1");
  const name = testName("Plan Proposal LLC");
  await page.goto("/clients/new");
  await page.getByLabel("Legal name").fill(name);
  await page.getByRole("tab", { name: "Services & plan" }).click();
  await page.getByRole("radio", { name: /Send a proposal first/ }).check();
  await page.getByRole("checkbox", { name: "VAT-2.1 VAT Registration" }).check();
  await page.getByRole("checkbox", { name: "TP-3.1 TP Benchmarking Report" }).check();
  await expect(page.getByText("Nothing is created until the client accepts the proposal.")).toBeVisible();
  await page.getByRole("button", { name: "Add client" }).click();

  await expect(page).toHaveURL(/\/proposals\/new\?client=/, { timeout: 30_000 });
  await expect(page.getByText("Client added. The services you ticked are below")).toBeVisible();
  await expect(page.getByLabel("Client", { exact: true })).toHaveValue(new URL(page.url()).searchParams.get("client") ?? "");
  await expect(page.getByRole("checkbox", { name: "VAT-2.1 VAT Registration" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "TP-3.1 TP Benchmarking Report" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "CT-1.4 Corporate Tax Return Preparation & Filing" })).not.toBeChecked();
  // nothing was set up for the client yet
  const db = testAdmin();
  const { data: client } = await db.from("clients").select("id").eq("legal_name", name).single();
  const { count } = await db.from("tasks").select("id", { count: "exact", head: true }).eq("client_id", client?.id);
  expect(count).toBe(0);
});

test("Add client goes section by section: Next checks each one, and the save is only on the last", async ({ page }) => {
  await logIn(page, "staff1");
  await page.goto("/clients/new");
  const add = page.getByRole("button", { name: "Add client" });
  const next = (to: string) => page.getByRole("button", { name: `Next: ${to}` });
  const open = (name: string) => expect(page.getByRole("tab", { name })).toHaveAttribute("aria-selected", "true");
  await expect(add).toHaveCount(0);

  // the legal name is needed before going on; Enter goes on too, it doesn't save
  await next("Identity").click();
  await expect(page.getByText("Enter the legal name.")).toBeVisible();
  await open("Company");
  await page.getByLabel("Legal name").fill("Never Saved LLC");
  await page.getByLabel("Legal name").press("Enter");
  await open("Identity");
  await expect(page.getByText("Section 2 of 6")).toBeVisible();
  // what was left empty in Company is counted on its tab
  await expect(page.getByRole("tab", { name: "Company" })).toContainText(/\d yellow boxes still empty/);

  // a wrong number is caught here, not at the end
  await page.getByLabel("Emirates ID number").fill("123");
  await next("Tax").click();
  await expect(page.getByText("An Emirates ID looks like")).toBeVisible();
  await open("Identity");
  await page.getByLabel("Emirates ID number").fill("784-1990-1234567-1");
  await next("Tax").click();
  await open("Tax");
  await page.getByRole("button", { name: "Back" }).click();
  await open("Identity");
  await expect(page.getByLabel("Emirates ID number")).toHaveValue("784-1990-1234567-1");
  await next("Tax").click();
  await page.getByLabel("Corporate Tax TRN").fill("999");
  await next("Contacts").click();
  await expect(page.getByText("A TRN has 15 digits.")).toBeVisible();
  await page.getByLabel("Corporate Tax TRN").fill("");
  await next("Contacts").click();
  await page.getByLabel("Email", { exact: true }).fill("not-an-email");
  await next("Group").click();
  await expect(page.getByText("Contact 1: Enter the contact's name.")).toBeVisible();
  await page.getByLabel("Email", { exact: true }).fill("");
  await next("Group").click();
  await expect(add).toHaveCount(0);
  await next("Services & plan").click();

  // the last section: the save, and what is still empty with a way back
  await expect(add).toBeVisible();
  const left = page.getByTestId("still-empty");
  await expect(left).toContainText("You can still add the client");
  await left.getByRole("button", { name: /^Tax \(\d\)$/ }).click();
  await open("Tax");
  // nothing is saved by this test
});

test("fields that still need an answer are yellow until they are filled in", async ({ page }) => {
  await logIn(page, "staff1");
  await page.goto("/clients/new");
  const name = page.getByLabel("Legal name");
  // the app's own --color-yellow-bg, as the browser shows it (dark on screen since 9 Dec 2026)
  const yellow = await page.evaluate(() => {
    const probe = document.createElement("div");
    probe.style.backgroundColor = "var(--color-yellow-bg)";
    document.body.append(probe);
    const colour = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return colour;
  });
  expect(yellow).not.toBe("rgba(0, 0, 0, 0)");
  await expect(name).toHaveAttribute("data-empty", "true");
  await expect(name).toHaveCSS("background-color", yellow);
  await name.fill("Yellow Box Check LLC");
  await expect(name).toHaveAttribute("data-empty", "false");
  await expect(name).not.toHaveCSS("background-color", yellow);
  await name.fill("");
  await expect(name).toHaveAttribute("data-empty", "true");
  // nothing is saved by this test
});

test("import with documents: each dropped file goes to its client and ticks its checklist", async ({ page }) => {
  await logIn(page, "staff1");
  const name = testName("Docs Import LLC");
  const started = new Date(Date.now() - 10 * 86_400_000);
  const dayFirst = `${String(started.getDate()).padStart(2, "0")}/${String(started.getMonth() + 1).padStart(2, "0")}/${started.getFullYear()}`;
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["Client name", "Corporate Tax TRN"], [name, fakeTrn()]]), "Clients");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["Client name", "Service", "Work status", "Date the deadline counts from"], [name, "CT-1.1", "Open", dayFirst]]), "Open work");
  await page.goto("/clients/import");
  await page.getByLabel("Excel file").setInputFiles({ name: "new-clients.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer });
  await page.getByRole("button", { name: "Read the file" }).click();
  // filled in by itself: the clients show without pressing anything else
  await expect(page.getByText("New: 1")).toBeVisible({ timeout: 30_000 });

  await page.getByTestId("drop-files").setInputFiles([
    { name: `${name} - Trade Licence.pdf`, mimeType: "application/pdf", buffer: TINY_PDF },
    { name: "scan_0001.pdf", mimeType: "application/pdf", buffer: TINY_PDF },
  ]);
  await expect(page.getByText("2 documents: 1 matched to a client, 1 to choose (yellow)")).toBeVisible();
  await expect(page.getByLabel(`Type of ${name} - Trade Licence.pdf`)).toHaveValue("Trade License");
  await page.getByRole("button", { name: "Remove scan_0001.pdf" }).click();
  await page.getByRole("button", { name: "Import 1 client and 1 document", exact: true }).click();
  await expect(page.getByText(/1 document uploaded to its client, 1 checklist line ticked\./)).toBeVisible({ timeout: 60_000 });

  const db = testAdmin();
  const { data: client } = await db.from("clients").select("id").eq("legal_name", name).single();
  const { data: docs } = await db.from("client_documents").select("doc_type, file_name").eq("client_id", client?.id);
  expect(docs).toEqual([{ doc_type: "Trade License", file_name: `${name} - Trade Licence.pdf` }]);
  const { data: lines } = await db.from("task_checklist").select("label, received, tasks!inner(client_id)").eq("tasks.client_id", client?.id).eq("received", true);
  expect(lines?.map((l) => l.label)).toEqual(["Valid Trade License"]);
});

test("a client's Documents tab takes several documents at once", async ({ page }) => {
  const client = await createTestClient("Drop Docs LLC", { trade_license_expiry: "2030-06-30" });
  await logIn(page, "staff1");
  await page.goto(`/clients/${client.id}?tab=documents`);
  // a passport with its expiry printed on it, as a real PDF with text
  const passport = new jsPDF();
  passport.text(["Passport", "Name: Test Owner", "Expires: 20/05/2031"], 20, 20);
  await page.getByTestId("drop-files").setInputFiles([
    { name: "Passport of owner.pdf", mimeType: "application/pdf", buffer: Buffer.from(passport.output("arraybuffer")) },
    { name: "Trade Licence 2030.pdf", mimeType: "application/pdf", buffer: TINY_PDF },
  ]);
  await expect(page.getByLabel("Type of Passport of owner.pdf")).toHaveValue("Passport");
  // the date is read from inside the PDF
  await expect(page.getByLabel("Expiry of Passport of owner.pdf")).toHaveValue("2031-05-20", { timeout: 15_000 });
  await expect(page.getByText("Read from the file")).toBeVisible();
  await expect(page.getByLabel("Type of Trade Licence 2030.pdf")).toHaveValue("Trade License");
  // a trade licence's expiry comes from the client's details
  await expect(page.getByLabel("Expiry of Trade Licence 2030.pdf")).toHaveValue("2030-06-30");
  await page.getByRole("button", { name: "Upload 2 documents" }).click();
  await expect(page.getByText(/2 documents uploaded\./)).toBeVisible({ timeout: 60_000 });
  const { data: docs } = await testAdmin().from("client_documents").select("doc_type, expiry_date").eq("client_id", client.id).order("doc_type");
  expect(docs).toEqual([
    { doc_type: "Passport", expiry_date: "2031-05-20" },
    { doc_type: "Trade License", expiry_date: "2030-06-30" },
  ]);
});

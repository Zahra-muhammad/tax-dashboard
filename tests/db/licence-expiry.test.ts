/**
 * Trade licence expiry, end to end on the demo data (user, 26 Dec 2026):
 *   1. every client has a licence expiry, and client documents carry expiry dates;
 *   2. "Don't let it slip": a licence expiring within 30 days is amber, an expired one red;
 *   3. the daily job reminds the account owner 30 days before (and emails the client: held while
 *      emails are switched off, queued when they are on).
 */
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { buildDashboard, type DashboardInput } from "../../lib/dashboard/model";
import { loadJobContext } from "../../lib/jobs/context";
import { addDays, isoDate, type IsoDate } from "../../lib/tax-rules/dates";
import { loadDemoData } from "../../scripts/seed/load";
import { createTestDb, createUser, runJobsAsRole } from "./harness";

const TODAY = isoDate("2026-12-26");
let db: PGlite;
let head: string;

const one = async <T>(sql: string, params: unknown[] = []) => (await db.query<{ v: T }>(sql, params)).rows[0]?.v as T;
const clientId = (name: string) => one<string>(`select id as v from public.clients where legal_name = $1`, [name]);
const setLicence = async (name: string, expiry: IsoDate) => db.query(`update public.clients set trade_license_expiry = $2 where legal_name = $1`, [name, expiry]);

/** The slip board's licence rows, as the dashboard builds them from the database. */
async function licenceRows() {
  const jc = await loadJobContext(db);
  const clients = (
    await db.query<DashboardInput["clients"][number]>(`
      select c.id, c.legal_name, c.status, c.tax_treatment, c.vat_trn, c.trade_license_expiry::text, c.emirates_id_expiry::text, c.passport_expiry::text,
             c.last_12m_revenue_fils::float8 as last_12m_revenue_fils, c.last_12m_taxable_sales_fils::float8 as last_12m_taxable_sales_fils,
             null as last_contact_at, false as has_open_work
      from public.clients c where c.archived_at is null`)
  ).rows;
  const dash = buildDashboard({
    ctx: { today: TODAY, dueSoonDays: 14, noUpdateDays: 14, month: "2026-12" },
    tasks: [],
    clients,
    proposals: [],
    invoices: [],
    engagements: [],
    rules: jc.rules,
    settings: { clientSilentDays: 14, expiryWarningDays: 30, thresholdWarningPercent: 90, proposalNoReplyDays: 14, invoiceToRaiseAlertDays: 10, holidaysReminderMonthDay: "12-01" },
    nextYearHolidaysEntered: true,
    isAdmin: true,
    scopeQuery: "",
  });
  return dash.slip.filter((s) => s.kind === "expiring" && s.badge === "Licence");
}

beforeAll(async () => {
  db = await createTestDb();
  head = await createUser(db, "head", "hamza.qureshi@demo.finapt.test", "Hamza Qureshi");
  const users = {
    admin: await createUser(db, "admin", "sara.malik@demo.finapt.test", "Sara Malik"),
    head,
    staff: [
      await createUser(db, "staff", "priya.nair@demo.finapt.test", "Priya Nair"),
      await createUser(db, "staff", "yousef.saleh@demo.finapt.test", "Yousef Saleh"),
      await createUser(db, "staff", "daniel.brooks@demo.finapt.test", "Daniel Brooks"),
    ] as const,
  };
  await loadDemoData(db, users, TODAY);
});

describe("1. licence expiry on every client, expiry dates on documents", () => {
  it("every demo client has a trade licence expiry, and its trade licence document carries the same date", async () => {
    expect(await one<number>(`select count(*)::int as v from public.clients where trade_license_expiry is null`)).toBe(0);
    const mismatched = await one<number>(`
      select count(*)::int as v from public.clients c
      where not exists (select 1 from public.client_documents d where d.client_id = c.id and d.doc_type = 'Trade License' and d.expiry_date = c.trade_license_expiry)`);
    expect(mismatched).toBe(0);
    expect(await one<number>(`select count(*)::int as v from public.client_documents where doc_type in ('Emirates ID', 'Passport') and expiry_date is null`)).toBe(0);
  });

  it("uploading the renewed licence moves the client's licence expiry forward (never back)", async () => {
    const id = await clientId("Desert Rose Interiors LLC");
    const before = await one<string>(`select trade_license_expiry::text as v from public.clients where id = $1`, [id]);
    const renewed = addDays(isoDate(before), 365);
    await db.query(`insert into public.client_documents (client_id, doc_type, file_path, expiry_date) values ($1, 'Trade License', $2, $3)`, [id, `clients/${id}/renewed.pdf`, renewed]);
    expect(await one<string>(`select trade_license_expiry::text as v from public.clients where id = $1`, [id])).toBe(renewed);
    // an older copy uploaded later doesn't move it back
    await db.query(`insert into public.client_documents (client_id, doc_type, file_path, expiry_date) values ($1, 'Trade License', $2, $3)`, [id, `clients/${id}/old.pdf`, before]);
    expect(await one<string>(`select trade_license_expiry::text as v from public.clients where id = $1`, [id])).toBe(renewed);
    await setLicence("Desert Rose Interiors LLC", isoDate(before)); // back as the seed had it, for the tests below
  });
});

describe("2. Don't let it slip", () => {
  it("a licence expiring within 30 days is amber, an expired one red, one further away isn't there", async () => {
    await setLicence("Marina Foods FZE", addDays(TODAY, -5));
    await setLicence("Al Noor Trading LLC", addDays(TODAY, 45));
    const rows = await licenceRows();
    const row = (name: string) => rows.find((r) => r.detail === name);
    expect(row("Desert Rose Interiors LLC")).toMatchObject({ tone: "amber", title: "Trade licence expires in 12 days" });
    expect(row("Aurora Textiles FZE")).toMatchObject({ tone: "amber", title: "Trade licence expires in 25 days" });
    expect(row("Marina Foods FZE")).toMatchObject({ tone: "red", title: "Trade licence expired 5 days ago" });
    expect(row("Al Noor Trading LLC")).toBeUndefined();
    // even in its last days it stays amber until it has really expired
    await setLicence("Al Noor Trading LLC", addDays(TODAY, 2));
    expect((await licenceRows()).find((r) => r.detail === "Al Noor Trading LLC")?.tone).toBe("amber");
  });
});

describe("3. the daily job's 30-day reminder", () => {
  it("the owner is told and the client emailed (held while emails are off), once", async () => {
    const id = await clientId("Aurora Textiles FZE");
    const owner = await one<string>(`select owner_id as v from public.clients where id = $1`, [id]);
    expect(owner).toBeTruthy();
    await runJobsAsRole(db, TODAY, { emailLive: false });
    expect(await one<number>(`select count(*)::int as v from public.notifications where user_id = $1 and kind = 'licence_renewal' and link = $2`, [owner, `/clients/${id}`])).toBe(1);
    expect(await one<string>(`select status as v from public.email_outbox where client_id = $1 and template_key = 'renewal_reminder'`, [id])).toBe("held");
    expect(await one<number>(`select count(*)::int as v from public.reminders where client_id = $1 and kind = 'licence_renewal'`, [id])).toBe(1);
    // the next day: nothing again for the same licence
    await runJobsAsRole(db, addDays(TODAY, 1), { emailLive: false });
    expect(await one<number>(`select count(*)::int as v from public.notifications where user_id = $1 and kind = 'licence_renewal' and link = $2`, [owner, `/clients/${id}`])).toBe(1);
  });

  it("with emails switched on, the client's email is queued to be sent", async () => {
    await setLicence("Marina Foods FZE", addDays(TODAY, 20));
    const id = await clientId("Marina Foods FZE");
    await runJobsAsRole(db, addDays(TODAY, 2), { emailLive: true });
    expect(await one<string>(`select status as v from public.email_outbox where client_id = $1 and template_key = 'renewal_reminder'`, [id])).toBe("queued");
  });

  it("a client with no account owner: the Head of department is told instead of nobody", async () => {
    await db.query(`update public.clients set owner_id = null, trade_license_expiry = $2 where legal_name = $1`, ["Al Noor Trading LLC", addDays(TODAY, 15)]);
    const id = await clientId("Al Noor Trading LLC");
    await runJobsAsRole(db, addDays(TODAY, 3), { emailLive: false });
    expect(await one<number>(`select count(*)::int as v from public.notifications where user_id = $1 and kind = 'licence_renewal' and link = $2`, [head, `/clients/${id}`])).toBe(1);
  });
});

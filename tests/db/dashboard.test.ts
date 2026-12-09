/** Phase 5: the dashboard on the demo data (PGlite). */
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { buildDashboard, type Dashboard, type DashboardInput } from "../../lib/dashboard/model";
import { formatAed } from "../../lib/money";
import { moneyAmount, onMoneyList } from "../../lib/payments/money";
import { loadJobContext } from "../../lib/jobs/context";
import { applyTaskQuery, matchesFilter, type FilterContext, type TaskRow } from "../../lib/tasks/model";
import { isoDate } from "../../lib/tax-rules/dates";
import { loadDemoData } from "../../scripts/seed/load";
import { createTestDb, createUser } from "./harness";

const TODAY = isoDate("2026-11-21");
let db: PGlite;
let rows: TaskRow[];
let dash: Dashboard;
let input: DashboardInput;
const ctx: FilterContext = { today: TODAY, dueSoonDays: 14, noUpdateDays: 14, month: "2026-11" };

beforeAll(async () => {
  db = await createTestDb();
  const users = {
    admin: await createUser(db, "admin", "a@test.local"),
    head: await createUser(db, "head", "h@test.local"),
    staff: [await createUser(db, "staff", "s1@test.local"), await createUser(db, "staff", "s2@test.local"), await createUser(db, "staff", "s3@test.local")] as const,
  };
  await loadDemoData(db, users, TODAY);

  rows = (
    await db.query<TaskRow>(`
      select t.id, t.client_id, c.legal_name as client_name, c.status as client_status, t.service_id, s.code as service_code, s.short_name as service_name, s.tax,
             tt.code as tracker_code, tt.stages, tt.expected_days, tt.warn_day, tt.escalate_day, t.stage, t.status, t.assignee_id, null as assignee_name, t.reviewer_id,
             t.period_label, t.period_end::text, t.legal_deadline::text, t.legal_deadline_source, t.legal_deadline_rule_key, t.started_at::text,
             to_char(t.last_update_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as last_update_at, t.fta_query_reply_by::text,
             to_char(t.filed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as filed_at, null as closed_at,
             coalesce((select sum(i.amount_fils) from public.invoices i where i.task_id = t.id and i.status = 'to_raise'), 0)::float8 as unbilled_fils
      from public.tasks t join public.clients c on c.id = t.client_id join public.services s on s.id = t.service_id join public.tracker_types tt on tt.id = s.tracker_type_id
      where t.archived_at is null and t.status <> 'skipped'`)
  ).rows;

  const jc = await loadJobContext(db);
  input = {
    ctx,
    tasks: rows,
    clients: (
      await db.query<DashboardInput["clients"][number]>(`
        select c.id, c.legal_name, c.status, c.tax_treatment, c.vat_trn, c.trade_license_expiry::text, c.emirates_id_expiry::text, c.passport_expiry::text,
               c.last_12m_revenue_fils::float8 as last_12m_revenue_fils, c.last_12m_taxable_sales_fils::float8 as last_12m_taxable_sales_fils,
               (select max(at)::text from public.communications m where m.client_id = c.id) as last_contact_at,
               exists (select 1 from public.tasks t where t.client_id = c.id and t.status in ('open', 'waiting_on_client', 'with_fta')) as has_open_work
        from public.clients c`)
    ).rows,
    proposals: (await db.query<DashboardInput["proposals"][number]>(`select p.id, p.ref_no, c.legal_name as client_name, p.status, p.sent_at::text from public.proposals p join public.clients c on c.id = p.client_id`)).rows,
    invoices: (
      await db.query<DashboardInput["invoices"][number]>(`
        select i.id, c.legal_name as client_name, i.status, i.total_fils::float8 as total_fils, i.amount_fils::float8 as amount_fils,
               coalesce((select sum(amount_fils) from public.payments p where p.invoice_id = i.id), 0)::float8 as paid_fils,
               i.issued_at::text, i.raise_from::text, i.due_at::text,
               coalesce((select json_agg(json_build_object('amount_fils', p.amount_fils::float8, 'paid_at', p.paid_at::text)) from public.payments p where p.invoice_id = i.id and p.archived_at is null), '[]'::json) as payments
        from public.invoices i join public.clients c on c.id = i.client_id`)
    ).rows,
    engagements: (await db.query<DashboardInput["engagements"][number]>(`select e.id, e.client_id, c.legal_name as client_name, e.provider_name, e.revenue_group, e.asp_appointed_on::text from public.einvoicing_engagements e join public.clients c on c.id = e.client_id`)).rows,
    rules: jc.rules,
    settings: { clientSilentDays: 14, expiryWarningDays: 30, thresholdWarningPercent: 90, proposalNoReplyDays: 14, invoiceToRaiseAlertDays: 10, holidaysReminderMonthDay: "12-01" },
    nextYearHolidaysEntered: false,
    isAdmin: true,
    scopeQuery: "",
  };
  dash = buildDashboard(input);
});

describe("dashboard on the demo data", () => {
  it("every summary-card number matches the list it opens", () => {
    for (const card of dash.cards) {
      const filter = new URL(card.href, "http://x").searchParams.get("filter");
      const list = applyTaskQuery(rows, { filter: filter as "due_soon" }, ctx);
      expect(card.count, card.key).toBe(list.length);
    }
    expect(dash.cards.find((c) => c.key === "with_fta")?.count).toBeGreaterThan(0);
  });

  it("services at a glance match their lists too (open, due soon, overdue, filed this month)", () => {
    for (const s of dash.services.filter((x) => !x.onHold)) {
      expect(s.overdue).toBe(applyTaskQuery(rows, { filter: "overdue", tax: s.tax }, ctx).length);
      expect(s.dueSoon).toBe(applyTaskQuery(rows, { filter: "due_soon", tax: s.tax }, ctx).length);
      expect(s.filedThisMonth).toBe(applyTaskQuery(rows, { filter: "filed_this_month", tax: s.tax }, ctx).length);
      expect(s.open).toBe(rows.filter((r) => r.tax === s.tax && matchesFilter(r, "open", ctx)).length);
    }
    expect(dash.services.find((s) => s.tax === "P2")?.onHold).toBe(true);
  });

  it("shows the near-threshold clients from the seed on the slip board", () => {
    const vat = dash.slip.find((s) => s.kind === "vat_threshold" && s.detail.startsWith("Jumeirah Bloom"));
    const sbr = dash.slip.find((s) => s.kind === "sbr_threshold" && s.detail.startsWith("Lumen Education"));
    // Golden Dune Events is already above AED 375,000 and has its VAT registration under way
    expect(dash.slip.find((s) => s.kind === "vat_threshold" && s.detail.startsWith("Golden Dune"))?.title).toBe("Above the VAT registration threshold");
    expect(vat?.detail).toMatch(/^Jumeirah Bloom Florists LLC/);
    expect(vat?.title).toBe("Taxable sales at 93% of the VAT threshold");
    expect(sbr?.detail).toMatch(/^Lumen Education Centre LLC/);
    expect(sbr?.title).toBe("Revenue at 95% of the SBR limit");
  });

  it("shows the other seeded warnings, with the penalty at risk", () => {
    const kinds = new Set(dash.slip.map((s) => s.kind));
    for (const k of ["past_expected", "fta_query", "registration", "expiring", "proposal_no_reply", "tp_day", "reconsideration", "refund_limit", "invoice_to_raise", "client_silent", "no_update"] as const) {
      expect(kinds.has(k), k).toBe(true);
    }
    const titles = (kind: string) => dash.slip.filter((s) => s.kind === kind).map((s) => s.title);
    expect(titles("past_expected")).toContain("Day 131 of ~120");
    expect(titles("fta_query")).toContain("FTA query: reply in 4 days");
    expect(titles("tp_day")).toContain("TP benchmarking: Day 5 of ~7");
    // an old refund claim: its deadline (31 Dec 2026) comes from the transitional rule
    expect(dash.slip.find((s) => s.kind === "refund_limit" && s.detail.startsWith("Emirates Spice"))?.title).toBe("Old refund claim: file within 40 days (transitional rule)");
    expect(dash.slip.find((s) => s.kind === "registration" && s.penalty)?.penalty).toBe("AED 10,000 if late");
  });

  it("sorts the slip board most urgent first", () => {
    const u = dash.slip.map((s) => s.urgency);
    expect(u).toEqual([...u].sort((a, b) => a - b));
  });

  it("each money figure is the total of the Payments list it opens (same definitions)", () => {
    const month = ctx.month;
    for (const [list, key] of [["issued_this_month", "invoiced"], ["paid_this_month", "received"], ["outstanding", "outstanding"]] as const) {
      const shown = input.invoices.filter((i) => onMoneyList(i, list, month));
      expect(shown.reduce((s, i) => s + moneyAmount(i, list, month), 0), list).toBe(dash.money[key]);
    }
  });

  it("'Done but not billed' with a real amount: the card, the Money tile and the list it opens agree (the seed has none)", () => {
    const base = rows.find((r) => r.status === "open");
    if (!base) throw new Error("no open task in the seed");
    const done = { ...base, id: "00000000-0000-0000-0000-00000000d0ne", status: "done", filed_at: `${ctx.month}-05T10:00:00Z`, unbilled_fils: 525_000 };
    const withDone = buildDashboard({ ...input, tasks: [...rows, done] });
    const list = applyTaskQuery([...rows, done], { filter: "done_unbilled" }, ctx);
    const listTotal = list.reduce((s, r) => s + r.unbilled_fils, 0);
    expect(listTotal).toBeGreaterThanOrEqual(525_000);
    expect(withDone.money.doneNotBilled).toBe(listTotal);
    const card = withDone.cards.find((c) => c.key === "done_unbilled");
    expect(card?.count).toBe(list.length);
    expect(card?.value).toBe(formatAed(listTotal));
    // the same task was filed this month: its tax's "Filed" number counts it, and matches its list
    const row = withDone.services.find((x) => x.tax === done.tax);
    expect(row?.filedThisMonth).toBeGreaterThanOrEqual(1);
    expect(row?.filedThisMonth).toBe(applyTaskQuery([...rows, done], { filter: "filed_this_month", tax: done.tax }, ctx).length);
  });

  it("adds up the money", () => {
    expect(dash.money.outstanding).toBeGreaterThan(0);
    expect(dash.money.doneNotBilled).toBe(rows.filter((r) => matchesFilter(r, "done_unbilled", ctx)).reduce((s, r) => s + r.unbilled_fils, 0));
  });
});

describe("what the dashboard shows (approved design, docs/design/FinApt_Dashboard_Plan.png)", () => {
  it("gives every summary card a coloured hint line: amber, red, red, blue", () => {
    expect(dash.cards.map((c) => c.tone)).toEqual(["amber", "red", "red", "blue"]);
    for (const c of dash.cards) expect(c.hint.length, c.key).toBeGreaterThan(0);
    expect(dash.cards.find((c) => c.key === "client_not_responding")?.hint).toBe("Missing documents 14+ days");
    expect(dash.cards.find((c) => c.key === "done_unbilled")?.hint).toMatch(/^\d+ tasks? ready to invoice$/);
  });

  it("the 'due in 14 days' hint names the biggest group, e.g. 'N VAT returns due 28 Nov'", () => {
    const hint = dash.cards.find((c) => c.key === "due_soon")?.hint ?? "";
    expect(hint).toMatch(/^\d+ .+ due \d{1,2} [A-Z][a-z]{2}/);
  });

  it("shows each slip row as 'Client · what', the details, and a short pill", () => {
    const over = dash.slip.find((s) => s.kind === "past_expected" && s.title === "Day 131 of ~120");
    expect(over?.badge).toBe("Over time");
    expect(over?.tone).toBe("red");
    expect(over?.heading).toBe(over?.detail); // "Client · service · period"
    expect(over?.sub).toMatch(/^Day 131 of ~120 · /);
    expect(over?.progress).toEqual({ value: 131, max: 120 });

    const fta = dash.slip.find((s) => s.kind === "fta_query" && s.title === "FTA query: reply in 4 days");
    expect(fta?.badge).toBe("4 days left");
    expect(fta?.heading).toMatch(/ · FTA query on /);

    const vat = dash.slip.find((s) => s.kind === "vat_threshold" && s.detail.startsWith("Jumeirah Bloom"));
    expect(vat?.heading).toBe("Jumeirah Bloom Florists LLC · sales near AED 375,000");
    expect(vat?.badge).toBe("Watch");
    // the 30 days come from the tax rule, not from the code
    expect(vat?.sub).toMatch(/VAT registration due 30 days after passing$/);

    const tp = dash.slip.find((s) => s.kind === "tp_day");
    expect(tp?.badge).toBe("Day 5 of 7");
    expect(tp?.progress).toEqual({ value: 5, max: 7 });

    const proposal = dash.slip.find((s) => s.kind === "proposal_no_reply");
    expect(proposal?.badge).toBe("No reply");
    expect(proposal?.tone).toBe("grey");
    expect(proposal?.heading).toMatch(/^Proposal FA-TAX-\d{4}-\d{4} · /);

    const expiring = dash.slip.find((s) => s.kind === "expiring" && s.badge === "Licence");
    if (expiring && !expiring.title.includes("expired")) expect(["blue", "red"]).toContain(expiring.tone);
  });

  it("keeps the penalty at risk on the row", () => {
    const reg = dash.slip.find((s) => s.kind === "registration" && s.penalty);
    expect(reg?.penalty).toBe("AED 10,000 if late");
  });

  it("builds this month's mini calendar (Mon–Sun weeks) with government deadlines on it", () => {
    const days = dash.calendar.weeks.flat();
    expect(dash.calendar.weeks.every((w) => w.length === 7)).toBe(true);
    expect(days).toContain(TODAY);
    expect((days[0] ?? "") <= "2026-11-01" && (days.at(-1) ?? "") >= "2026-11-30").toBe(true);
    expect(dash.calendar.events.some((e) => e.kind === "government")).toBe(true);
    expect(dash.calendar.events.every((e) => e.date >= (days[0] ?? "") && e.date <= (days.at(-1) ?? ""))).toBe(true);
  });

  it("shows the same items as the Calendar page, including the reminders sent (grey)", () => {
    const withReminder = buildDashboard({
      ...input,
      reminders: [{ id: "r1", date: "2026-11-18", kind: "missing_docs_day_7", audience: "client", task_id: "t1", client_id: null, invoice_id: null, client_name: "Al Noor" }],
    });
    expect(withReminder.calendar.events).toContainEqual({
      date: "2026-11-18",
      kind: "reminder",
      source: "sent",
      title: "Documents reminder (day 7): Al Noor",
      what: "Documents reminder (day 7)",
      who: "Al Noor",
      href: "/tasks/t1",
    });
  });
});

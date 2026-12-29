/**
 * The dashboard, as a pure function of the data. The summary cards and the
 * "services at a glance" numbers use the SAME task filters as the task lists
 * they link to, so a number always matches the list it opens.
 */
import { buildEvents, monthGrid, type CalendarEvent, type CalendarInput } from "../calendar";
import { formatAed } from "../money";
import { moneyFigures } from "../payments/money";
import { applyTaskQuery, matchesFilter, timelineOf, type FilterContext, type TaskRow, type TaxCode } from "../tasks/model";
import { addDays, daysBetween, formatDate, isIsoDate, isoDate, type IsoDate } from "../tax-rules/dates";
import { penaltyAtRisk } from "../tax-rules/penalties";
import { dateValue, intValue, ruleInForce, type TaxRule } from "../tax-rules/rules";

export interface DashClient {
  id: string;
  legal_name: string;
  status: string;
  tax_treatment: string | null;
  vat_trn: string | null;
  trade_license_expiry: string | null;
  emirates_id_expiry: string | null;
  passport_expiry: string | null;
  last_12m_revenue_fils: number | null;
  last_12m_taxable_sales_fils: number | null;
  last_contact_at: string | null;
  has_open_work: boolean;
}

export interface DashProposal {
  id: string;
  ref_no: string;
  client_name: string;
  status: string;
  sent_at: string | null;
}

export interface DashInvoice {
  id: string;
  client_name: string;
  status: string;
  total_fils: number;
  amount_fils: number;
  paid_fils: number;
  issued_at: string | null;
  raise_from: string | null;
  due_at: string | null;
  /** its payments (not archived): the money figures come from these (lib/payments/money.ts) */
  payments: DashPayment[];
}

export interface DashPayment {
  amount_fils: number;
  paid_at: string;
}

export interface DashEngagement {
  id: string;
  client_id: string;
  client_name: string;
  provider_name: string;
  revenue_group: "large" | "small" | "government" | null;
  asp_appointed_on: string | null;
}

export interface DashboardInput {
  ctx: FilterContext;
  tasks: TaskRow[];
  clients: DashClient[];
  proposals: DashProposal[];
  invoices: DashInvoice[];
  engagements: DashEngagement[];
  /** reminders the daily job sent this month, for the mini calendar (same as the Calendar page) */
  reminders?: CalendarInput["reminders"];
  rules: TaxRule[];
  settings: {
    clientSilentDays: number;
    expiryWarningDays: number;
    thresholdWarningPercent: number;
    proposalNoReplyDays: number;
    invoiceToRaiseAlertDays: number;
    holidaysReminderMonthDay: string; // "12-01"
    /** day of the last missing-documents reminder; after it the client is "Not responding" */
    notRespondingAfterDays?: number;
  };
  nextYearHolidaysEntered: boolean;
  isAdmin: boolean;
  /** "&mine=1" when the dashboard shows only my work */
  scopeQuery: string;
}

export type SlipKind =
  | "past_expected"
  | "fta_query"
  | "registration"
  | "no_update"
  | "client_silent"
  | "expiring"
  | "vat_threshold"
  | "sbr_threshold"
  | "proposal_no_reply"
  | "tp_day"
  | "reconsideration"
  | "refund_limit"
  | "einvoicing_asp"
  | "invoice_to_raise"
  | "holidays";

export type SlipTone = "red" | "amber" | "blue" | "grey";

export interface SlipItem {
  kind: SlipKind;
  title: string;
  detail: string;
  href: string;
  /** smaller = more urgent; negative = already late */
  urgency: number;
  tone: SlipTone;
  penalty: string | null;
  /** What the row shows (approved design): "Client · what" in bold, then the details, then a short pill. */
  heading: string;
  sub: string;
  badge: string;
  /** A bar under the row, e.g. day 131 of ~120 (shown full and red when past). */
  progress: { value: number; max: number } | null;
}

export type CardTone = "amber" | "red" | "blue";

export interface Dashboard {
  cards: { key: string; label: string; value: string; count: number; href: string; hint: string; tone: CardTone }[];
  slip: SlipItem[];
  services: { tax: TaxCode; name: string; onHold: boolean; open: number; dueSoon: number; overdue: number; filedThisMonth: number }[];
  money: { invoiced: number; received: number; outstanding: number; doneNotBilled: number };
  /** this month's weeks (Mon–Sun) and what falls on each day, for the mini calendar */
  calendar: { weeks: IsoDate[][]; events: CalendarEvent[] };
}

const TAX_NAMES: [TaxCode, string][] = [
  ["CT", "Corporate Tax"],
  ["VAT", "VAT"],
  ["TP", "Transfer Pricing"],
  ["EINV", "E-invoicing"],
  ["P2", "Pillar Two"],
];

const pct = (part: number, whole: number) => (whole > 0 ? Math.floor((part * 100) / whole) : 0);

/** "24 Nov" this year, "24 Nov 2027" otherwise. */
function shortDate(d: string, today: IsoDate): string {
  if (!isIsoDate(d)) return d;
  const full = formatDate(d);
  return d.slice(0, 4) === today.slice(0, 4) ? full.slice(0, -5) : full;
}

/** "4 days left", "Due today", "3 days late" */
function daysLeftBadge(left: number): string {
  if (left === 0) return "Due today";
  if (left < 0) return `${-left} ${-left === 1 ? "day" : "days"} late`;
  return `${left} ${left === 1 ? "day" : "days"} left`;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "VAT returns" for return tasks, otherwise the service name. */
function workName(t: TaskRow, n: number): string {
  if (t.tracker_code === "return") return `${t.tax} ${n === 1 ? "return" : "returns"}`;
  return t.service_name;
}

/** The day of the last missing-documents reminder (setting [3, 7, 14] → 14); after it the client is "Not responding". */
export function lastReminderDay(raw: unknown): number | undefined {
  if (!Array.isArray(raw)) return undefined;
  const days = raw.filter((d): d is number => typeof d === "number" && Number.isInteger(d) && d > 0);
  return days.length > 0 ? Math.max(...days) : undefined;
}

export function buildDashboard(input: DashboardInput): Dashboard {
  const { ctx, tasks, rules, settings } = input;
  const today = ctx.today;
  const q = input.scopeQuery;
  const count = (filter: Parameters<typeof matchesFilter>[1]) => tasks.filter((t) => matchesFilter(t, filter, ctx)).length;
  const unbilled = tasks.filter((t) => matchesFilter(t, "done_unbilled", ctx)).reduce((s, t) => s + t.unbilled_fils, 0);

  // the coloured line under each number (approved design)
  const dueSoon = tasks.filter((t) => matchesFilter(t, "due_soon", ctx));
  const groups = new Map<string, { t: TaskRow; n: number }>();
  for (const t of dueSoon) {
    if (!t.legal_deadline) continue;
    const k = `${t.tracker_code === "return" ? t.tax : t.service_code}|${t.legal_deadline}`;
    const g = groups.get(k);
    if (g) g.n++;
    else groups.set(k, { t, n: 1 });
  }
  const biggest = [...groups.values()].sort((a, b) => b.n - a.n || (a.t.legal_deadline ?? "").localeCompare(b.t.legal_deadline ?? ""))[0];
  const dueHint = biggest
    ? `${biggest.n} ${workName(biggest.t, biggest.n)} due ${shortDate(biggest.t.legal_deadline ?? "", today)}`
    : `Nothing due in the next ${ctx.dueSoonDays} days`;
  // FTA queries to answer by Sunday ("this week" means today to Sunday, as on the Team page)
  const dow = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7; // Monday = 0
  const sunday = addDays(today, 6 - dow);
  const queriesThisWeek = tasks.filter((t) => matchesFilter(t, "open", ctx) && t.fta_query_reply_by && isIsoDate(t.fta_query_reply_by) && t.fta_query_reply_by >= today && t.fta_query_reply_by <= sunday).length;
  const doneUnbilledCount = count("done_unbilled");

  const cards: Dashboard["cards"] = [
    { key: "due_soon", label: `Due in ${ctx.dueSoonDays} days`, count: dueSoon.length, value: String(dueSoon.length), href: `/tasks?filter=due_soon${q}`, hint: dueHint, tone: "amber" },
    {
      key: "with_fta",
      label: "Stuck with the FTA",
      count: count("with_fta"),
      value: String(count("with_fta")),
      href: `/tasks?filter=with_fta${q}`,
      hint: queriesThisWeek > 0 ? `${plural(queriesThisWeek, "query needs", "queries need")} a reply this week` : "No FTA query to answer this week",
      tone: "red",
    },
    {
      key: "client_not_responding",
      label: "Client not responding",
      count: count("client_not_responding"),
      value: String(count("client_not_responding")),
      href: `/tasks?filter=client_not_responding${q}`,
      hint: `Missing documents ${settings.notRespondingAfterDays ?? 14}+ days`,
      tone: "red",
    },
    {
      key: "done_unbilled",
      label: "Done but not billed",
      count: doneUnbilledCount,
      value: formatAed(unbilled),
      href: `/tasks?filter=done_unbilled${q}`,
      hint: `${plural(doneUnbilledCount, "task", "tasks")} ready to invoice`,
      tone: "blue",
    },
  ];

  // --------------------------------------------------------------- slip board
  const slip: SlipItem[] = [];
  const penaltyText = (code: string, deadline: string | null) => {
    if (!deadline || !isIsoDate(deadline)) return null;
    const p = penaltyAtRisk(code, deadline, rules);
    return p.kind === "amount" || p.kind === "right_lost" || p.kind === "unknown" ? p.text : null;
  };
  const open = tasks.filter((t) => matchesFilter(t, "open", ctx));
  const dueSoonWindow = ctx.dueSoonDays;
  const short = (d: string) => shortDate(d, today);
  /** "with the FTA", "waiting on the client", or the stage ("prepared") */
  const stateOf = (t: TaskRow) =>
    t.status === "with_fta"
      ? "with the FTA"
      : t.status === "waiting_on_client"
        ? "waiting on the client"
        : /^[A-Z]{2,}/.test(t.stage)
          ? t.stage
          : t.stage.charAt(0).toLowerCase() + t.stage.slice(1);
  const whoOf = (t: TaskRow) => (t.assignee_name ? ` · assigned to ${t.assignee_name.split(" ")[0]}` : " · not assigned yet");
  /** how far from the start towards the legal deadline */
  const towardsDeadline = (t: TaskRow): SlipItem["progress"] => {
    if (!t.legal_deadline || !isIsoDate(t.legal_deadline) || !isIsoDate(t.started_at)) return null;
    const total = daysBetween(t.started_at, t.legal_deadline);
    return total > 0 ? { value: Math.max(0, daysBetween(t.started_at, today)), max: total } : null;
  };

  for (const t of open) {
    const tl = timelineOf(t, today);
    const where = `${t.client_name} · ${t.service_name}${t.period_label ? ` · ${t.period_label}` : ""}`;
    const row = { href: `/tasks/${t.id}`, detail: where, heading: where };
    if (tl.overExpected) {
      slip.push({
        ...row,
        kind: "past_expected",
        title: `${tl.dayLabel}`,
        urgency: -(tl.day - (t.expected_days ?? 0)),
        tone: "red",
        penalty: null,
        sub: `${tl.dayLabel} · ${stateOf(t)}${whoOf(t)}`,
        badge: "Over time",
        progress: { value: tl.day, max: t.expected_days ?? tl.day },
      });
    }
    if (t.fta_query_reply_by && isIsoDate(t.fta_query_reply_by)) {
      const left = daysBetween(today, t.fta_query_reply_by);
      slip.push({
        ...row,
        kind: "fta_query",
        title: `FTA query: reply ${left < 0 ? `${-left} days late` : `in ${left} days`}`,
        urgency: left,
        tone: left <= 7 ? "red" : "amber",
        penalty: null,
        heading: `${t.client_name} · FTA query on ${t.service_name}`,
        sub: `Reply needed by ${short(t.fta_query_reply_by)}${whoOf(t)}`,
        badge: daysLeftBadge(left),
        progress: null,
      });
    }
    const daysLeft = tl.daysToDeadline;
    if (t.tracker_code === "registration" && daysLeft !== null && t.stages.indexOf(t.stage) < t.stages.indexOf("Submitted") && daysLeft <= 30) {
      slip.push({
        ...row,
        kind: "registration",
        title: `Registration deadline ${daysLeft < 0 ? `passed ${-daysLeft} days ago` : `in ${daysLeft} days`}`,
        urgency: daysLeft,
        tone: daysLeft <= 7 ? "red" : "amber",
        penalty: penaltyText(t.service_code, t.legal_deadline),
        sub: `Legal deadline ${short(t.legal_deadline ?? "")} · ${stateOf(t)}${whoOf(t)}`,
        badge: daysLeftBadge(daysLeft),
        progress: towardsDeadline(t),
      });
    }
    if (matchesFilter(t, "no_update", ctx)) {
      slip.push({
        ...row,
        kind: "no_update",
        title: `No update for ${ctx.noUpdateDays}+ days`,
        urgency: 5,
        tone: "amber",
        penalty: null,
        sub: `No update for ${ctx.noUpdateDays}+ days · ${stateOf(t)}${whoOf(t)}`,
        badge: "No update",
        progress: null,
      });
    }
    if (t.tracker_code === "tp_benchmarking" && t.warn_day !== null && tl.day >= t.warn_day) {
      slip.push({
        ...row,
        kind: "tp_day",
        title: `TP benchmarking: ${tl.dayLabel}`,
        urgency: (t.expected_days ?? 7) - tl.day,
        tone: tl.dayTone === "red" ? "red" : "amber",
        penalty: null,
        heading: `${t.client_name} · ${t.service_name}`,
        sub: `${tl.dayLabel} · ${stateOf(t)}${whoOf(t)}`,
        badge: `Day ${tl.day} of ${t.expected_days ?? tl.day}`,
        progress: t.expected_days ? { value: tl.day, max: t.expected_days } : null,
      });
    }
    if ((t.service_code === "CT-1.5" || t.service_code === "VAT-2.7") && daysLeft !== null && daysLeft <= dueSoonWindow && t.stages.indexOf(t.stage) < t.stages.indexOf("FTA review")) {
      slip.push({
        ...row,
        kind: "reconsideration",
        title: `Reconsideration window closes ${daysLeft < 0 ? `${-daysLeft} days ago` : `in ${daysLeft} days`}`,
        urgency: daysLeft,
        tone: daysLeft <= 7 ? "red" : "amber",
        penalty: penaltyText(t.service_code, t.legal_deadline),
        sub: `Request due by ${short(t.legal_deadline ?? "")} · ${stateOf(t)}${whoOf(t)}`,
        badge: daysLeftBadge(daysLeft),
        progress: towardsDeadline(t),
      });
    }
    if (t.service_code === "VAT-2.5" && daysLeft !== null && daysLeft <= 90) {
      slip.push({
        ...row,
        kind: "refund_limit",
        // an old claim (5 years over, or ending by 31 Dec 2026) under the transitional rule says so
        title:
          t.legal_deadline_rule_key === "proc.refund.transitional_deadline"
            ? `Old refund claim: file ${daysLeft < 0 ? `(late by ${-daysLeft} days)` : `within ${daysLeft} days`} (transitional rule)`
            : `Refund claim must be filed ${daysLeft < 0 ? `(late by ${-daysLeft} days)` : `within ${daysLeft} days`}`,
        urgency: daysLeft,
        tone: daysLeft <= 30 ? "red" : "amber",
        penalty: penaltyText(t.service_code, t.legal_deadline),
        sub: `Claim must be filed by ${short(t.legal_deadline ?? "")}${whoOf(t)}`,
        badge: daysLeftBadge(daysLeft),
        progress: null,
      });
    }
  }

  // clients
  const vatRule = ruleInForce(rules, "vat.registration.mandatory_threshold", today);
  const sbrRule = ruleInForce(rules, "ct.sbr.revenue_limit", today);
  const applyRule = ruleInForce(rules, "vat.registration.days_to_apply", today);
  const vatLimit = vatRule ? intValue(vatRule, "fils") : null;
  const sbrLimit = sbrRule ? intValue(sbrRule, "fils") : null;
  const applyDays = applyRule ? intValue(applyRule, "days") : null;
  for (const c of input.clients) {
    if (c.status === "inactive") continue;
    if (c.has_open_work) {
      const last = c.last_contact_at ? c.last_contact_at.slice(0, 10) : null;
      const silent = last && isIsoDate(last) ? daysBetween(last, today) : null;
      if (silent === null || silent >= settings.clientSilentDays) {
        slip.push({
          kind: "client_silent",
          title: silent === null ? "No contact logged" : `Client silent for ${silent} days`,
          detail: c.legal_name,
          href: `/clients/${c.id}?tab=communication`,
          urgency: 6,
          tone: "amber",
          penalty: null,
          heading: `${c.legal_name} · client silent`,
          sub: silent === null || !last ? "No contact logged yet" : `Last contact ${short(last)} · ${silent} days ago`,
          badge: "Silent",
          progress: null,
        });
      }
    }
    for (const [label, badge, date] of [
      ["trade licence", "Licence", c.trade_license_expiry],
      ["Emirates ID", "Emirates ID", c.emirates_id_expiry],
      ["passport", "Passport", c.passport_expiry],
    ] as const) {
      if (!date || !isIsoDate(date)) continue;
      const left = daysBetween(today, date);
      if (left <= settings.expiryWarningDays) {
        const Label = label.charAt(0).toUpperCase() + label.slice(1);
        slip.push({
          kind: "expiring",
          title: `${Label} ${left < 0 ? `expired ${-left} days ago` : `expires in ${left} days`}`,
          detail: c.legal_name,
          href: `/clients/${c.id}?tab=documents`,
          urgency: left,
          // amber while it is still valid (within the warning days), red once it has expired (user, 26 Dec 2026)
          tone: left < 0 ? "red" : "amber",
          penalty: null,
          heading: `${c.legal_name} · ${label} ${left < 0 ? "expired" : "expires"} ${short(date)}`,
          sub: `${left < 0 ? `Expired ${-left} days ago` : left === 0 ? "Expires today" : `In ${left} days`} · ask the client for the renewed copy`,
          badge,
          progress: null,
        });
      }
    }
    // must register for VAT within N days of passing the threshold (taxable supplies, 12 months)
    if (vatLimit !== null && !c.vat_trn && c.last_12m_taxable_sales_fils !== null && pct(c.last_12m_taxable_sales_fils, vatLimit) >= settings.thresholdWarningPercent) {
      const over = c.last_12m_taxable_sales_fils > vatLimit;
      const must = applyDays !== null ? `Must register within ${applyDays} days of passing it.` : "Must register after passing it.";
      slip.push({
        kind: "vat_threshold",
        title: over ? "Above the VAT registration threshold" : `Taxable sales at ${pct(c.last_12m_taxable_sales_fils, vatLimit)}% of the VAT threshold`,
        detail: `${c.legal_name} · ${formatAed(c.last_12m_taxable_sales_fils)} of ${formatAed(vatLimit)} in 12 months. ${must}`,
        href: `/clients/${c.id}`,
        urgency: over ? -1 : 10,
        tone: over ? "red" : "amber",
        penalty: penaltyText("VAT-2.1", today),
        heading: `${c.legal_name} · sales ${over ? "above" : "near"} ${formatAed(vatLimit)}`,
        sub: `${formatAed(c.last_12m_taxable_sales_fils)} in 12 months · ${applyDays !== null ? `VAT registration due ${applyDays} days after passing` : "VAT registration due after passing"}`,
        badge: over ? "Over limit" : "Watch",
        progress: null,
      });
    }
    // above AED 3,000,000 revenue a client loses Small Business Relief
    if (sbrLimit !== null && c.tax_treatment === "sbr" && c.last_12m_revenue_fils !== null && pct(c.last_12m_revenue_fils, sbrLimit) >= settings.thresholdWarningPercent) {
      const over = c.last_12m_revenue_fils > sbrLimit;
      slip.push({
        kind: "sbr_threshold",
        title: over ? "Revenue above the Small Business Relief limit" : `Revenue at ${pct(c.last_12m_revenue_fils, sbrLimit)}% of the SBR limit`,
        detail: `${c.legal_name} · ${formatAed(c.last_12m_revenue_fils)} of ${formatAed(sbrLimit)}. Above it, Small Business Relief is lost.`,
        href: `/clients/${c.id}`,
        urgency: over ? -1 : 12,
        tone: over ? "red" : "amber",
        penalty: null,
        heading: `${c.legal_name} · revenue ${over ? "above" : "near"} ${formatAed(sbrLimit)}`,
        sub: `${formatAed(c.last_12m_revenue_fils)} in 12 months · above it, Small Business Relief is lost`,
        badge: over ? "Over limit" : "Watch",
        progress: null,
      });
    }
  }

  for (const p of input.proposals) {
    if (p.status !== "sent" || !p.sent_at) continue;
    const sent = isoDate(p.sent_at.slice(0, 10));
    const days = daysBetween(sent, today);
    if (days >= settings.proposalNoReplyDays) {
      slip.push({
        kind: "proposal_no_reply",
        title: `Proposal sent ${days} days ago, no reply`,
        detail: `${p.ref_no} · ${p.client_name}`,
        href: `/proposals/${p.id}`,
        urgency: 8,
        tone: "grey",
        penalty: null,
        heading: `Proposal ${p.ref_no} · ${p.client_name}`,
        sub: `Sent ${short(sent)} · no reply in ${days} days`,
        badge: "No reply",
        progress: null,
      });
    }
  }

  // the law allows N days (14) from the date of supply to issue a tax invoice
  const invoiceRule = ruleInForce(rules, "vat.tax_invoice.days_after_supply", today);
  const invoiceDays = invoiceRule ? intValue(invoiceRule, "days") : null;
  for (const i of input.invoices) {
    if (i.status !== "to_raise" || !i.raise_from || !isIsoDate(i.raise_from)) continue;
    const days = daysBetween(i.raise_from, today);
    if (days > settings.invoiceToRaiseAlertDays) {
      const late = invoiceDays !== null && days >= invoiceDays;
      const law = invoiceDays !== null ? ` Tax invoices are due within ${invoiceDays} days of supply.` : "";
      slip.push({
        kind: "invoice_to_raise",
        title: `Invoice still to raise after ${days} days`,
        detail: `${i.client_name} · ${formatAed(i.total_fils)}.${law}`,
        href: `/payments/${i.id}`,
        urgency: invoiceDays !== null ? invoiceDays - days : -days,
        tone: late ? "red" : "amber",
        penalty: null,
        heading: `${i.client_name} · invoice to raise`,
        sub: `${formatAed(i.total_fils)} · ${days} days since supply${invoiceDays !== null ? ` · due within ${invoiceDays} days` : ""}`,
        badge: late ? "Late" : "To raise",
        progress: invoiceDays !== null ? { value: days, max: invoiceDays } : null,
      });
    }
  }

  for (const e of input.engagements) {
    if (e.asp_appointed_on || !e.revenue_group) continue;
    const r = ruleInForce(rules, `einv.${e.revenue_group}.appoint_asp_by`, today);
    if (!r) continue;
    const by = dateValue(r);
    const left = daysBetween(today, by);
    if (left <= 60) {
      slip.push({
        kind: "einvoicing_asp",
        title: left < 0 ? `E-invoicing provider deadline passed ${-left} days ago` : `Appoint an e-invoicing provider within ${left} days`,
        detail: `${e.client_name} · ${e.provider_name}`,
        href: `/clients/${e.client_id}`,
        urgency: left,
        tone: left <= 14 ? "red" : "amber",
        penalty: null,
        heading: `${e.client_name} · e-invoicing provider`,
        sub: `Appoint an Accredited Service Provider by ${short(by)} · ${e.provider_name}`,
        badge: daysLeftBadge(left),
        progress: null,
      });
    }
  }

  if (input.isAdmin && !input.nextYearHolidaysEntered) {
    const year = Number(today.slice(0, 4));
    const warnFrom = isoDate(`${year}-${settings.holidaysReminderMonthDay}`);
    if (today >= warnFrom) {
      slip.push({
        kind: "holidays",
        title: `${year + 1} public holidays not entered yet`,
        detail: "Business-day deadlines need the official list.",
        href: "/settings/holidays",
        urgency: daysBetween(today, isoDate(`${year}-12-31`)),
        tone: "red",
        penalty: null,
        heading: `${year + 1} public holidays`,
        sub: "Not entered yet · business-day deadlines need the official list",
        badge: "Admin",
        progress: null,
      });
    }
  }

  slip.sort((a, b) => a.urgency - b.urgency);

  // ------------------------------------------------------- services at a glance
  const services = TAX_NAMES.map(([tax, name]) => {
    const rows = applyTaskQuery(tasks, { filter: "all", tax }, ctx);
    return {
      tax,
      name,
      onHold: tax === "P2",
      open: rows.filter((t) => matchesFilter(t, "open", ctx)).length,
      dueSoon: rows.filter((t) => matchesFilter(t, "due_soon", ctx)).length,
      overdue: rows.filter((t) => matchesFilter(t, "overdue", ctx)).length,
      filedThisMonth: rows.filter((t) => matchesFilter(t, "filed_this_month", ctx)).length,
    };
  });

  // ---------------------------------------------------------------- money
  // the same definitions as the Payments page, so each figure equals the list it opens
  const { invoiced, received, outstanding } = moneyFigures(input.invoices, ctx.month);

  // ---------------------------------------------------------- mini calendar
  // the same events as the Calendar page (lib/calendar.ts), for this month's grid
  const weeks = monthGrid(today);
  const events = buildEvents(
    {
      tasks: tasks.map((t) => ({
        id: t.id,
        client_name: t.client_name,
        service_name: t.service_name,
        legal_deadline: t.legal_deadline,
        fta_query_reply_by: t.fta_query_reply_by,
        expected_end: t.due_on ?? t.expected_end ?? null,
        open: matchesFilter(t, "open", ctx),
      })),
      clients: input.clients.filter((c) => c.status !== "inactive"),
      invoices: input.invoices.map((i) => ({ id: i.id, client_name: i.client_name, invoice_no: null, due_at: i.due_at, open: ["raised", "partly_paid", "overdue"].includes(i.status) })),
      reminders: input.reminders,
    },
    weeks[0]?.[0] ?? today,
    weeks.at(-1)?.[6] ?? today,
  );

  return { cards, slip, services, money: { invoiced, received, outstanding, doneNotBilled: unbilled }, calendar: { weeks, events } };
}

export function slipWindowEnd(today: IsoDate, days: number): IsoDate {
  return addDays(today, days);
}

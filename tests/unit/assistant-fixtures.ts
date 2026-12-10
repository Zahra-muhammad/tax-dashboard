/** A small made-up office for testing the assistant without a database. */
import type { BrainData, ClientInfo } from "@/lib/assistant/brain";
import { parseGuide, ruleDocs, serviceDocs, type Doc, type GuidePage, type RuleText, type ServiceInfo } from "@/lib/assistant/knowledge";
import type { Role } from "@/lib/auth/permissions";
import { openLink } from "@/lib/notifications/types";
import { isoDate } from "@/lib/tax-rules/dates";
import type { TaskRow } from "@/lib/tasks/model";
import type { Person } from "@/lib/team/model";

/** A Thursday. */
export const TODAY = isoDate("2026-12-10");
export const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export const SADAF = id(1);
export const PRIYA = id(2);
export const PRIYA_2 = id(3);
export const HEAD = id(4);
export const ADMIN = id(5);

export const PEOPLE: Person[] = [
  { id: SADAF, full_name: "Sadaf Malik", role: "staff", active: true },
  { id: PRIYA, full_name: "Priya Nair", role: "staff", active: true },
  { id: PRIYA_2, full_name: "Priya Shah", role: "staff", active: true },
  { id: id(6), full_name: "Omar Gone", role: "staff", active: false },
  { id: HEAD, full_name: "Hana Head", role: "head", active: true },
  { id: ADMIN, full_name: "Adam Admin", role: "admin", active: true },
];

export const FALCON = id(20);
export const FALCON_2 = id(21);
export const CORAL = id(22);
export const CLIENTS: ClientInfo[] = [
  { id: FALCON, name: "Falcon Tech LLC", tradeName: null, status: "active" },
  { id: FALCON_2, name: "Falcon Trading FZE", tradeName: null, status: "active" },
  { id: CORAL, name: "Coral Bay Foods LLC", tradeName: "Coral Bay", status: "active" },
];

const service = (n: number, code: string, shortName: string, tax: ServiceInfo["tax"], trackerCode: string, over: Partial<ServiceInfo> = {}): ServiceInfo => ({
  id: id(n), code, name: shortName, shortName, tax, enabled: true, trackerCode, trackerName: trackerCode, stages: ["Docs", "Received", "Submitted"], expectedDays: 28, ruleType: "manual", eventLabel: null, deadlineText: null, ...over,
});
export const SERVICES: ServiceInfo[] = [
  service(30, "CT-1.1", "CT Registration", "CT", "registration", { ruleType: "months_after_event", eventLabel: "Date of incorporation" }),
  service(31, "CT-1.2", "CT Deregistration", "CT", "deregistration", { ruleType: "months_after_event", eventLabel: "Date of cessation" }),
  service(32, "CT-1.4", "CT Return Preparation & Filing", "CT", "return", { ruleType: "months_after_year_end", expectedDays: null }),
  service(33, "VAT-2.1", "VAT Registration", "VAT", "registration", { ruleType: "days_after_event", eventLabel: "Date the registration threshold was passed" }),
  service(34, "VAT-2.4", "VAT Return Preparation & Filing", "VAT", "return", { ruleType: "days_after_period_end", expectedDays: null }),
  service(35, "VAT-2.6", "VAT Health Check", "VAT", "advisory"),
  service(36, "P2-4.6", "DMTT Advisory", "P2", "advisory", { enabled: false }),
];

export const T = { ctRegFalcon: id(40), vatRegTrading: id(41), ctRegCoral: id(42), vatReturnFalcon: id(43), vatReturnCoral: id(44), deregCoral: id(45), done: id(46) };

function task(tid: string, serviceId: string, clientId: string, over: Partial<TaskRow> = {}): TaskRow {
  const s = SERVICES.find((x) => x.id === serviceId)!;
  const c = CLIENTS.find((x) => x.id === clientId)!;
  return {
    id: tid, client_id: c.id, client_name: c.name, client_status: c.status, service_id: s.id, service_code: s.code, service_name: s.shortName, tax: s.tax, tracker_code: s.trackerCode, stages: s.stages,
    expected_days: s.expectedDays, warn_day: null, escalate_day: null, stage: "Docs", status: "open", assignee_id: null, assignee_name: null, reviewer_id: null, period_label: null, period_end: null,
    legal_deadline: null, legal_deadline_source: "rule", legal_deadline_rule_key: null, expected_end: null, due_on: null, priority: "normal", started_at: "2026-12-01", last_update_at: "2026-12-09T08:00:00Z",
    fta_query_reply_by: null, filed_at: null, closed_at: null, unbilled_fils: 0, ...over,
  };
}
export const TASKS: TaskRow[] = [
  task(T.ctRegFalcon, id(30), FALCON, { legal_deadline: "2026-12-15" }),
  task(T.vatRegTrading, id(33), FALCON_2, { legal_deadline: "2026-12-20", assignee_id: PRIYA, assignee_name: "Priya Nair" }),
  task(T.ctRegCoral, id(30), CORAL, { legal_deadline: "2026-12-05", assignee_id: PRIYA, assignee_name: "Priya Nair" }),
  task(T.vatReturnFalcon, id(34), FALCON, { legal_deadline: "2026-12-28", period_label: "Sep–Nov 2026", period_end: "2026-11-30", assignee_id: SADAF, assignee_name: "Sadaf Malik" }),
  task(T.vatReturnCoral, id(34), CORAL, { legal_deadline: "2026-12-28", period_label: "Sep–Nov 2026", period_end: "2026-11-30" }),
  task(T.deregCoral, id(31), CORAL, { legal_deadline: "2027-01-20" }),
  task(T.done, id(30), FALCON_2, { status: "done", stage: "Submitted", legal_deadline: "2026-11-01" }),
];

export const GUIDES: GuidePage[] = [
  parseGuide("clients.md", "# Clients\nPage: /clients, /clients/*\n\n## What this page is for\nEvery client and their work.\n\n## How to add a client\n1. Press “Add client”.\n2. Fill in the yellow boxes.\n\n## How to send the client a request for missing documents\nOpen the task and press “Request missing documents”.\n"),
  parseGuide("tasks.md", "# Tasks\nPage: /tasks, /tasks/*\n\n## What this page is for\nAll the work.\n\n## How to file a return\n1. Get the calculation approved.\n2. Press “Mark filed”.\n"),
];

const rule = (key: string, name: string, value: string, unit: RuleText["unit"], explanation: string, over: Partial<RuleText> = {}): RuleText => ({
  id: id(60), key, name, value, unit, explanation, legalReference: "Test reference", sourceUrl: null, effectiveFrom: isoDate("2023-06-01"), effectiveTo: null, confirmedByTaxTeam: false, referenceStatus: "stated", ...over,
});
export const RULES: RuleText[] = [
  rule("vat.registration.mandatory_threshold", "VAT mandatory registration threshold", "37500000", "fils", "Register when supplies go above this."),
  rule("vat.registration.voluntary_threshold", "VAT voluntary registration threshold", "18750000", "fils", "May register above this."),
  rule("ct.rate.standard", "CT rate above the 0% band limit", "900", "basis_points", "Above the limit."),
  rule("ct.rate.zero_band", "CT rate on income up to the 0% band limit", "0", "basis_points", "Up to the limit."),
  rule("vat.penalty.late_registration", "VAT late registration penalty", "1000000", "fils", "One fixed amount.", { confirmedByTaxTeam: true }),
  rule("pen.old", "Old penalty", "50000", "fils", "Ended.", { effectiveTo: isoDate("2026-04-13") }),
];

export function office(role: Role = "head", path = "/dashboard", over: Partial<BrainData> = {}): BrainData {
  const me = PEOPLE.find((p) => p.role === role)!;
  const docs: Doc[] = [...GUIDES.flatMap((g) => g.docs), ...ruleDocs(RULES, TODAY), ...serviceDocs(SERVICES)];
  return {
    me: { id: me.id, name: me.full_name, role },
    path,
    ctx: async () => ({ today: TODAY, dueSoonDays: 14, noUpdateDays: 14, month: "2026-12" }),
    people: async () => PEOPLE,
    tasks: async () => TASKS,
    clients: async () => CLIENTS,
    services: async () => SERVICES,
    notifications: async () => [],
    guides: async () => GUIDES,
    knowledge: async () => ({ docs, similar: null }),
    checklist: async () => [
      { label: "Trade license", required: true, received: true },
      { label: "Bank statements", required: true, received: false },
      { label: "Company stamp", required: false, received: false },
    ],
    repeats: async (c) => (c === CORAL ? [{ serviceId: id(34), frequency: "quarterly", nextRun: "2027-03-01" }] : []),
    deadline: async (_s, d) => (d.periodEnd ? "28 Oct 2026" : "not worked out: no date given"),
    pages: [{ label: "Payments", href: "/payments" }],
    open: (link) => openLink(link, role),
    ...over,
  };
}

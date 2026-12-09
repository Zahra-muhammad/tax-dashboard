/**
 * "Search everything" (user, 9 Dec 2026: "clients, services, dates, anything"): one box
 * that finds clients (name, trade name, TRN, licence number), their contacts, services,
 * tasks, proposals, invoices, documents and dates; for the Admin and the Head also tax
 * rules and the team. It always reads as the logged-in person, so the database's row
 * rules (RLS) decide what each person can find.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Role } from "@/lib/auth/permissions";
import { rowsOf } from "@/lib/data/must";
import { formatAed } from "@/lib/money";
import { OPEN_TASK_STATUSES } from "@/lib/tasks";
import { addDays, formatDate, type IsoDate } from "@/lib/tax-rules/dates";
import { likePattern, parseDateQuery, TAX_PAGE, type SearchGroup, type SearchHit } from "./query";

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const TASK_STATUS: Record<string, string> = {
  open: "Open",
  waiting_on_client: "Waiting on the client",
  with_fta: "With the FTA",
  done: "Done",
  closed: "Closed",
  skipped: "Skipped",
};

/** "partly_paid" → "Partly paid" */
const human = (s: string) => (s.charAt(0).toUpperCase() + s.slice(1)).replace(/_/g, " ");

const named = z.object({ legal_name: z.string() }).nullable();

const clientRow = z.object({
  id: z.string(),
  legal_name: z.string(),
  trade_name: z.string().nullable(),
  ct_trn: z.string().nullable(),
  vat_trn: z.string().nullable(),
  trade_license_no: z.string().nullable(),
});
const contactRow = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  role: z.string().nullable(),
  client: z.object({ id: z.string(), legal_name: z.string(), archived_at: z.string().nullable() }).nullable(),
});
const serviceRow = z.object({ id: z.string(), code: z.string(), tax: z.string(), name: z.string(), short_name: z.string().nullable(), enabled: z.boolean() });
const taskRow = z.object({
  id: z.string(),
  period_label: z.string().nullable(),
  status: z.string(),
  legal_deadline: z.string().nullable(),
  client: named,
  service: z.object({ code: z.string(), name: z.string(), short_name: z.string().nullable() }).nullable(),
});
const proposalRow = z.object({ id: z.string(), ref_no: z.string().nullable(), status: z.string(), total_fils: z.number().nullable(), client: named });
const invoiceRow = z.object({
  id: z.string(),
  invoice_no: z.string().nullable(),
  status: z.string(),
  total_fils: z.number().nullable(),
  due_at: z.string().nullable(),
  description: z.string().nullable(),
  client: named,
});

const documentRow = z.object({
  id: z.string(),
  doc_type: z.string(),
  file_name: z.string().nullable(),
  expiry_date: z.string().nullable(),
  client: z.object({ id: z.string(), legal_name: z.string(), archived_at: z.string().nullable() }).nullable(),
});
const ruleRow = z.object({
  id: z.string(),
  key: z.string(),
  name: z.string(),
  category: z.string(),
  legal_reference: z.string(),
  effective_from: z.string(),
  effective_to: z.string().nullable(),
  confirmed_by_tax_team: z.boolean(),
});
const personRow = z.object({ id: z.string(), full_name: z.string(), email: z.string(), role: z.string() });

const RULE_CATEGORY: Record<string, string> = {
  CT: "Corporate Tax",
  VAT: "VAT",
  PROCEDURES: "Procedures",
  PENALTIES: "Penalties",
  TP: "Transfer Pricing",
  EINV: "E-invoicing",
  P2: "Pillar Two",
};
const ROLE_NAME: Record<string, string> = { admin: "Admin", head: "Head of department", staff: "Staff" };

const TASK_COLUMNS = "id, period_label, status, legal_deadline, client:clients(legal_name), service:services(code, name, short_name)";
const INVOICE_COLUMNS = "id, invoice_no, status, total_fils, due_at, description, client:clients(legal_name)";

function taskHit(t: z.infer<typeof taskRow>): SearchHit {
  const what = t.service ? (t.service.short_name ?? t.service.name) : "Task";
  const bits = [t.client?.legal_name, TASK_STATUS[t.status] ?? human(t.status), t.legal_deadline ? `due ${formatDate(t.legal_deadline as IsoDate)}` : null].filter(Boolean);
  return { kind: "task", key: `task:${t.id}`, title: t.period_label ? `${what} · ${t.period_label}` : what, sub: bits.join(" · "), href: `/tasks/${t.id}` };
}

function invoiceHit(i: z.infer<typeof invoiceRow>): SearchHit {
  const bits = [i.client?.legal_name, human(i.status), i.total_fils !== null ? formatAed(i.total_fils) : null, i.due_at ? `due ${formatDate(i.due_at as IsoDate)}` : null].filter(Boolean);
  return { kind: "invoice", key: `invoice:${i.id}`, title: i.invoice_no ? `Invoice ${i.invoice_no}` : (i.description ?? "Invoice not raised yet"), sub: bits.join(" · "), href: `/payments/${i.id}` };
}

/** Open work first, then the soonest deadline. */
function openFirst(a: z.infer<typeof taskRow>, b: z.infer<typeof taskRow>): number {
  const open = (t: z.infer<typeof taskRow>) => ((OPEN_TASK_STATUSES as readonly string[]).includes(t.status) ? 0 : 1);
  return open(a) - open(b) || (a.legal_deadline ?? "9999").localeCompare(b.legal_deadline ?? "9999");
}

export async function searchEverything(supabase: SupabaseClient, q: string, today: IsoDate, role: Role): Promise<SearchGroup[]> {
  const like = likePattern(q);
  const date = parseDateQuery(q, today);
  if (!like && !date) return [];
  const groups: SearchGroup[] = [];

  // 1. dates: the calendar, and the deadlines and invoices on that day (or in that month)
  if (date) {
    // a day, or the first and last day of a month
    const from = date.kind === "day" ? date.date : (`${date.month}-01` as IsoDate);
    const end = date.kind === "day" ? date.date : addDays(`${addDays(from, 32).slice(0, 7)}-01` as IsoDate, -1);
    const [tasks, invoices] = await Promise.all([
      supabase
        .from("tasks")
        .select(TASK_COLUMNS)
        .is("archived_at", null)
        .in("status", [...OPEN_TASK_STATUSES])
        .gte("legal_deadline", from)
        .lte("legal_deadline", end)
        .order("legal_deadline")
        .limit(8),
      supabase.from("invoices").select(INVOICE_COLUMNS).is("archived_at", null).gte("due_at", from).lte("due_at", end).order("due_at").limit(5),
    ]);
    const label =
      date.kind === "day"
        ? formatDate(date.date)
        : `${MONTH_NAMES[Number(date.month.slice(5, 7)) - 1] ?? ""} ${date.month.slice(0, 4)}`;
    const calendarHref = date.kind === "day" ? `/calendar?view=week&date=${date.date}` : `/calendar?view=month&date=${date.month}-01`;
    groups.push({
      label: date.kind === "day" ? `On ${label}` : `In ${label}`,
      hits: [
        { kind: "date", key: `date:${from}`, title: `${label} in the calendar`, sub: date.kind === "day" ? "Everything due that week" : "The whole month", href: calendarHref },
        ...z.array(taskRow).parse(rowsOf(tasks)).map(taskHit),
        ...z.array(invoiceRow).parse(rowsOf(invoices)).map(invoiceHit),
      ],
    });
  }
  if (!like) return groups;

  // 2. things matched by their own words
  const lead = role === "admin" || role === "head";
  const none = Promise.resolve({ data: [], error: null });
  const [clientsRes, contactsRes, servicesRes, documentsRes, rulesRes, peopleRes] = await Promise.all([
    supabase
      .from("clients")
      .select("id, legal_name, trade_name, ct_trn, vat_trn, trade_license_no")
      .is("archived_at", null)
      .or(`legal_name.ilike.${like},trade_name.ilike.${like},ct_trn.ilike.${like},vat_trn.ilike.${like},trade_license_no.ilike.${like}`)
      .order("legal_name")
      .limit(50),
    supabase
      .from("client_contacts")
      .select("id, name, email, phone, role, client:clients(id, legal_name, archived_at)")
      .is("archived_at", null)
      .or(`name.ilike.${like},email.ilike.${like},phone.ilike.${like}`)
      .limit(8),
    supabase.from("services").select("id, code, tax, name, short_name, enabled").is("archived_at", null).or(`code.ilike.${like},name.ilike.${like},short_name.ilike.${like}`).order("sort_order").limit(50),
    supabase
      .from("client_documents")
      .select("id, doc_type, file_name, expiry_date, client:clients(id, legal_name, archived_at)")
      .is("archived_at", null)
      .or(`doc_type.ilike.${like},file_name.ilike.${like}`)
      .order("received_at", { ascending: false })
      .limit(8),
    // the rules and the team: only the Admin and the Head have those pages
    lead
      ? supabase
          .from("tax_rules")
          .select("id, key, name, category, legal_reference, effective_from, effective_to, confirmed_by_tax_team")
          .is("archived_at", null)
          .or(`name.ilike.${like},key.ilike.${like},legal_reference.ilike.${like}`)
          .order("effective_from", { ascending: false })
          .limit(30)
      : none,
    lead
      ? supabase.from("profiles").select("id, full_name, email, role").is("archived_at", null).eq("active", true).or(`full_name.ilike.${like},email.ilike.${like}`).order("full_name").limit(5)
      : none,
  ]);
  const clients = z.array(clientRow).parse(rowsOf(clientsRes));
  const contacts = z.array(contactRow).parse(rowsOf(contactsRes)).filter((c) => c.client && !c.client.archived_at);
  const services = z.array(serviceRow).parse(rowsOf(servicesRes));
  const documents = z.array(documentRow).parse(rowsOf(documentsRes)).filter((d) => d.client && !d.client.archived_at);
  // the version in force today first, then the newest
  const inForce = (r: z.infer<typeof ruleRow>) => r.effective_from <= today && (r.effective_to === null || today <= r.effective_to);
  const rules = z.array(ruleRow).parse(rowsOf(rulesRes)).sort((a, b) => Number(inForce(b)) - Number(inForce(a)));
  const people = z.array(personRow).parse(rowsOf(peopleRes));

  // 3. work linked to those clients or services, or matched by its own number
  const clientIds = clients.map((c) => c.id);
  const serviceIds = services.map((s) => s.id);
  const inList = (column: string, ids: string[]) => (ids.length ? [`${column}.in.(${ids.join(",")})`] : []);
  const [tasksRes, proposalsRes, invoicesRes] = await Promise.all([
    supabase
      .from("tasks")
      .select(TASK_COLUMNS)
      .is("archived_at", null)
      .or([`period_label.ilike.${like}`, `fta_reference.ilike.${like}`, ...inList("client_id", clientIds), ...inList("service_id", serviceIds)].join(","))
      .order("legal_deadline", { ascending: true, nullsFirst: false })
      .limit(40),
    supabase
      .from("proposals")
      .select("id, ref_no, status, total_fils, client:clients(legal_name)")
      .is("archived_at", null)
      .or([`ref_no.ilike.${like}`, ...inList("client_id", clientIds)].join(","))
      .order("created_at", { ascending: false })
      .limit(5),
    supabase
      .from("invoices")
      .select(INVOICE_COLUMNS)
      .is("archived_at", null)
      .or([`invoice_no.ilike.${like}`, `description.ilike.${like}`, ...inList("client_id", clientIds)].join(","))
      .order("created_at", { ascending: false })
      .limit(5),
  ]);
  const tasks = z.array(taskRow).parse(rowsOf(tasksRes)).sort(openFirst).slice(0, 6);
  const proposals = z.array(proposalRow).parse(rowsOf(proposalsRes));
  const invoices = z.array(invoiceRow).parse(rowsOf(invoicesRes));

  const push = (label: string, hits: SearchHit[]) => {
    if (hits.length) groups.push({ label, hits });
  };
  push(
    "Clients",
    clients.slice(0, 6).map((c) => ({
      kind: "client",
      key: `client:${c.id}`,
      title: c.legal_name,
      sub: [c.trade_name && c.trade_name !== c.legal_name ? c.trade_name : null, c.ct_trn ? `CT ${c.ct_trn}` : null, c.vat_trn ? `VAT ${c.vat_trn}` : null, c.trade_license_no]
        .filter(Boolean)
        .join(" · "),
      href: `/clients/${c.id}`,
    })),
  );
  push(
    "Contacts",
    contacts.slice(0, 5).map((c) => ({
      kind: "contact",
      key: `contact:${c.id}`,
      title: c.name,
      sub: [c.client?.legal_name, c.role, c.email, c.phone].filter(Boolean).join(" · "),
      href: `/clients/${c.client?.id ?? ""}`,
    })),
  );
  push("Tasks", tasks.map(taskHit));
  push(
    "Services",
    services.slice(0, 6).map((s) => ({
      kind: "service",
      key: `service:${s.id}`,
      title: `${s.code} ${s.name}`,
      sub: s.enabled ? `${s.tax === "EINV" ? "E-invoicing" : s.tax === "P2" ? "Pillar Two" : s.tax} service` : "On hold",
      href: `/services/${TAX_PAGE[s.tax] ?? "ct"}`,
    })),
  );
  push(
    "Proposals",
    proposals.map((p) => ({
      kind: "proposal",
      key: `proposal:${p.id}`,
      title: p.ref_no ? `Proposal ${p.ref_no}` : "Proposal (draft)",
      sub: [p.client?.legal_name, human(p.status), p.total_fils !== null ? formatAed(p.total_fils) : null].filter(Boolean).join(" · "),
      href: `/proposals/${p.id}`,
    })),
  );
  push("Invoices", invoices.map(invoiceHit));
  push(
    "Documents",
    documents.slice(0, 5).map((d) => ({
      kind: "document",
      key: `document:${d.id}`,
      title: d.doc_type,
      sub: [d.client?.legal_name, d.file_name, d.expiry_date ? `expires ${formatDate(d.expiry_date as IsoDate)}` : null].filter(Boolean).join(" · "),
      href: `/clients/${d.client?.id ?? ""}?tab=documents`,
    })),
  );
  push(
    "Tax rules",
    rules.slice(0, 5).map((r) => ({
      kind: "rule",
      key: `rule:${r.id}`,
      title: r.name,
      sub: [
        RULE_CATEGORY[r.category] ?? r.category,
        r.legal_reference || null,
        r.effective_to ? `${formatDate(r.effective_from as IsoDate)} to ${formatDate(r.effective_to as IsoDate)}` : `from ${formatDate(r.effective_from as IsoDate)}`,
        r.confirmed_by_tax_team ? "Confirmed" : "Not confirmed",
      ]
        .filter(Boolean)
        .join(" · "),
      href: `/settings/rules#rule-${r.id}`,
    })),
  );
  push(
    "Team",
    people.map((p) => ({
      kind: "person",
      key: `person:${p.id}`,
      title: p.full_name,
      sub: [ROLE_NAME[p.role] ?? p.role, p.email, "their open tasks"].join(" · "),
      href: `/tasks?assignee=${p.id}`,
    })),
  );
  return groups;
}

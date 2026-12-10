import { Reveal } from "@/components/motion/Reveal";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { archiveRowAction } from "../actions";
import { CommunicationForm, ContactForm, DocumentUploadForm } from "@/components/clients/ClientSubForms";
import { RevealIdentity } from "@/components/clients/RevealIdentity";
import { HistoryList } from "@/components/history/HistoryList";
import { EinvoicingCard } from "@/components/clients/EinvoicingCard";
import { ActivityList, BigNumbers, OnboardingTimeline, StatusBox, WhatChanged } from "@/components/clients/ClientOverviewParts";
import { ClientCalculations, type ReturnWithoutCalc } from "@/components/clients/ClientCalculations";
import { ClientCrumbs, ClientIdentity, ClientTabs, isClientTab } from "@/components/clients/ClientProfileHeader";
import { ServiceStatusList } from "@/components/clients/ClientServices";
import { AssignButton } from "@/components/tasks/AssignDialog";
import { PriorityPill } from "@/components/tasks/PriorityPill";
import { Icon } from "@/components/ui/icons";
import { Button, ButtonLink, Card, CardHeader, EmptyState, Pill, TaxDot } from "@/components/ui/basics";
import { FormMessage } from "@/components/ui/form";
import { getCurrentUser } from "@/lib/auth/session";
import { calcFigures, groupCalculations, type CalcRow, type CalcStatus } from "@/lib/clients/calculations";
import { planSummary } from "@/lib/clients/plan";
import { CLIENT_TYPE_LABELS, LEGAL_FORM_LABELS, MONTHS, TAX_TREATMENT_LABELS } from "@/lib/clients/schema";
import { clientServices, STATE_LABEL, type ServiceStatus } from "@/lib/clients/services";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { formatAed } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";
import { daysBetween, dubaiToday, isIsoDate, type IsoDate } from "@/lib/tax-rules/dates";
import { lastReminderDay } from "@/lib/dashboard/model";
import { loadClientOverview, type ClientOverview } from "@/lib/data/client-overview";
import { OPEN_TASK_STATUSES } from "@/lib/tasks";
import { isAssignable, type AssignTask } from "@/lib/team/assign";
import { rowsOf } from "@/lib/data/must";

export const metadata: Metadata = { title: "Client" };

const clientSchema = z.object({
  id: z.uuid(),
  legal_name: z.string(),
  trade_name: z.string().nullable(),
  client_type: z.string().nullable(),
  legal_form: z.string().nullable(),
  trade_license_no: z.string().nullable(),
  trade_license_expiry: z.string().nullable(),
  emirates_id_masked: z.string().nullable(),
  emirates_id_expiry: z.string().nullable(),
  passport_masked: z.string().nullable(),
  passport_expiry: z.string().nullable(),
  ct_trn: z.string().nullable(),
  vat_trn: z.string().nullable(),
  financial_year_end_month: z.number().nullable(),
  financial_year_end_day: z.number().nullable(),
  tax_treatment: z.string().nullable(),
  vat_tax_period: z.string().nullable(),
  vat_period_start_month: z.number().nullable(),
  address: z.string().nullable(),
  status: z.string(),
  parent_client_id: z.string().nullable(),
  last_12m_revenue_fils: z.number().nullable(),
  last_12m_taxable_sales_fils: z.number().nullable(),
  notes: z.string().nullable(),
  owner: z.object({ full_name: z.string() }).nullable(),
  parent: z.object({ id: z.string(), legal_name: z.string() }).nullable(),
});

const taskSchema = z.object({
  id: z.uuid(),
  stage: z.string(),
  status: z.string(),
  period_label: z.string().nullable(),
  legal_deadline: z.string().nullable(),
  created_at: z.string(),
  filed_at: z.string().nullable(),
  closed_at: z.string().nullable(),
  last_update_at: z.string(),
  assignee_id: z.string().nullable(),
  due_on: z.string().nullable(),
  priority: z.enum(["normal", "high", "urgent"]),
  service: z.object({
    id: z.string(),
    code: z.string(),
    short_name: z.string(),
    tax: z.enum(["CT", "VAT", "TP", "EINV", "P2"]),
    tracker: z.object({ stages: z.array(z.string()) }).nullable(),
  }),
  assignee: z.object({ full_name: z.string() }).nullable(),
});

const repeatSchema = z.object({ service_id: z.string(), frequency: z.string(), next_run: z.string() });

const calcSchema = z.object({
  id: z.string(),
  task_id: z.string().nullable(),
  type: z.enum(["ct", "vat"]),
  version: z.number(),
  status: z.enum(["draft", "in_review", "approved", "superseded"]),
  result_json: z.unknown(),
  created_at: z.string(),
  prepared_by: z.string().nullable(),
  reviewed_by: z.string().nullable(),
  reviewed_at: z.string().nullable(),
  review_comment: z.string().nullable(),
  input_document_ids: z.array(z.string()).nullable(),
  task: z.object({ period_label: z.string().nullable(), filed_at: z.string().nullable(), service: z.object({ short_name: z.string(), tax: z.string() }).nullable() }).nullable(),
});

/** CT and VAT return tasks: the ones the calculator is opened from */
const CALC_SERVICES = new Set(["CT-1.4", "VAT-2.4"]);

function expiryPill(date: string | null, today: string) {
  if (!date || !isIsoDate(date) || !isIsoDate(today)) return null;
  const days = daysBetween(today, date);
  if (days < 0) return <Pill tone="red">Expired</Pill>;
  if (days <= 30) return <Pill tone="amber">Expires in {days} days</Pill>;
  return null;
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="py-2">
      <dt className="text-[12px] text-muted">{label}</dt>
      <dd className="mt-0.5">{children}</dd>
    </div>
  );
}

export default async function ClientPage({ params, searchParams }: PageProps<"/clients/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  if (!z.uuid().safeParse(id).success) notFound();
  const tab = isClientTab(sp.tab) ? sp.tab : "overview";
  const user = await getCurrentUser();
  const supabase = await createClient();
  const today = dubaiToday();

  // The group parent points back at the clients table itself: Supabase's API embeds
  // that by the column name (parent_client_id). A foreign-key-name hint finds nothing.
  const { data: raw, error: clientError } = await supabase
    .from("clients")
    .select("*, owner:profiles!clients_owner_id_fkey(full_name), parent:parent_client_id(id, legal_name)")
    .eq("id", id)
    .is("archived_at", null)
    .maybeSingle();
  // a failed query is an error, not "this client doesn't exist"
  if (clientError) throw clientError;
  if (!raw) notFound();
  const client = clientSchema.parse(raw);

  const [members, contacts, tasks, repeats, calcs] = await Promise.all([
    supabase.from("clients").select("id, legal_name").eq("parent_client_id", id).is("archived_at", null),
    supabase.from("client_contacts").select("id, name, role, email, phone, is_primary").eq("client_id", id).is("archived_at", null).order("is_primary", { ascending: false }),
    supabase
      .from("tasks")
      .select(
        "id, stage, status, period_label, legal_deadline, created_at, filed_at, closed_at, last_update_at, assignee_id, due_on, priority, service:services!tasks_service_id_fkey(id, code, short_name, tax, tracker:tracker_types(stages)), assignee:profiles!tasks_assignee_id_fkey(full_name)",
      )
      .eq("client_id", id)
      .is("archived_at", null)
      .order("created_at", { ascending: false }),
    supabase.from("recurrences").select("service_id, frequency, next_run").eq("client_id", id).eq("active", true).is("archived_at", null),
    supabase
      .from("calculations")
      .select(
        "id, task_id, type, version, status, result_json, created_at, prepared_by, reviewed_by, reviewed_at, review_comment, input_document_ids, task:tasks(period_label, filed_at, service:services!tasks_service_id_fkey(short_name, tax))",
      )
      .eq("client_id", id)
      .is("archived_at", null)
      .order("version", { ascending: false }),
  ]);
  const taskRows = z.array(taskSchema).parse(rowsOf(tasks));
  const services = clientServices(
    taskRows.map((t) => ({
      id: t.id,
      serviceId: t.service.id,
      code: t.service.code,
      name: t.service.short_name,
      tax: t.service.tax,
      stages: t.service.tracker?.stages ?? [t.stage],
      stage: t.stage,
      status: t.status,
      periodLabel: t.period_label,
      legalDeadline: t.legal_deadline,
      finishedAt: t.filed_at ?? t.closed_at ?? t.last_update_at,
      createdAt: t.created_at,
      assignee: t.assignee?.full_name ?? null,
    })),
    z.array(repeatSchema).parse(rowsOf(repeats)).map((r) => ({ serviceId: r.service_id, frequency: r.frequency, nextRun: r.next_run })),
    today,
  );
  const calcRows = z.array(calcSchema).parse(rowsOf(calcs));
  const { data: reminderDays } = await supabase.from("settings").select("value").eq("key", "client_missing_docs_reminder_days").maybeSingle();
  const overview = await loadClientOverview(supabase, client, today, lastReminderDay(reminderDays?.value) ?? 14);

  const fye =
    client.financial_year_end_month && client.financial_year_end_day ? `${client.financial_year_end_day} ${MONTHS[client.financial_year_end_month - 1]}` : "—";
  // the Head and the Admin assign this client's open work from here
  const assignable: AssignTask[] =
    user.role === "staff"
      ? []
      : taskRows.filter(isAssignable).map((t) => ({
          id: t.id,
          title: [t.service.short_name, t.period_label].filter(Boolean).join(" · "),
          assigneeId: t.assignee_id,
          legalDeadline: t.legal_deadline,
          dueOn: t.due_on,
          priority: t.priority,
        }));
  const calcReturns = calcRows.map((c) => `${c.task_id}:${c.type}`);
  const returnsWithoutCalc = taskRows.filter(
    (t) => CALC_SERVICES.has(t.service.code) && (OPEN_TASK_STATUSES as readonly string[]).includes(t.status) && !calcReturns.includes(`${t.id}:${t.service.tax === "VAT" ? "vat" : "ct"}`),
  ).length;

  return (
    <>
      {sp.created === "1" ? (
        <div className="mb-4">
          <FormMessage tone="success">
            Client added.
            {typeof sp.plan_tasks === "string" || typeof sp.plan_repeats === "string" ? (
              <>
                {" "}Plan set up: {planSummary(Number(sp.plan_tasks) || 0, Number(sp.plan_repeats) || 0)}.{" "}
                <Link href={`/clients/${id}?tab=services`} className="font-medium underline">See the services</Link>
              </>
            ) : null}
          </FormMessage>
        </div>
      ) : null}
      {sp.saved === "1" ? <div className="mb-4"><FormMessage tone="success">Changes saved.</FormMessage></div> : null}
      {typeof sp.calc_saved === "string" ? (
        <div className="mb-4">
          <FormMessage tone="success">Calculation saved to this client{/^\d+$/.test(sp.calc_saved) ? ` as version ${sp.calc_saved}` : ""}. It needs the reviewer&apos;s approval before the return can be filed.</FormMessage>
        </div>
      ) : null}
      {typeof sp.upload_failed === "string" ? <div className="mb-4"><FormMessage tone="error">Some files didn&apos;t upload: {sp.upload_failed}. Add them on the Documents tab.</FormMessage></div> : null}

      <ClientCrumbs client={client} />
      <ClientIdentity
        client={client}
        actions={
          <>
            <ButtonLink href={`/clients/${id}/edit`} variant="ghost" className="text-muted">
              <Icon name="edit" size={15} />
              Edit
            </ButtonLink>
            <ButtonLink href={`/tasks/new?client=${id}`}>New task</ButtonLink>
            <ButtonLink href={`/proposals/new?client=${id}`}>New proposal</ButtonLink>
            {assignable.length ? <AssignButton tasks={assignable} label="Assign work" /> : null}
            <ButtonLink href={`/clients/${id}?tab=communication#log-contact`} variant="primary">
              <Icon name="phone" size={15} />
              Log contact
            </ButtonLink>
          </>
        }
      />

      <OnboardingTimeline steps={overview.steps} />

      <ClientTabs clientId={id} current={tab} counts={{ services: services.length, calculations: new Set(calcReturns).size + returnsWithoutCalc }} />

      {/* the activity column sits on the right on a laptop, and below the content on a phone */}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Reveal k={tab} className="block min-w-0">
      {tab === "overview" ? (
        <OverviewTab overview={overview} client={client} fye={fye} today={today} members={rowsOf(members).map((m) => ({ id: String(m.id), name: String(m.legal_name) }))} contacts={rowsOf(contacts)} services={services} canArchive={user.role !== "staff"} />
      ) : null}
      {tab === "services" ? <ServicesTab tasks={taskRows} services={services} clientId={id} today={today} assignable={assignable} /> : null}
      {tab === "calculations" ? <CalculationsTab rows={calcRows} tasks={taskRows} clientId={id} /> : null}
      {tab === "documents" ? <DocumentsTab clientId={id} today={today} canArchive={user.role !== "staff"} /> : null}
      {tab === "communication" ? <CommunicationTab clientId={id} /> : null}
      {tab === "fees" ? <FeesTab clientId={id} /> : null}
      {tab === "history" ? <HistoryTab clientId={id} /> : null}
        </Reveal>
        <aside className="min-w-0">
          <ActivityList items={overview.activity} />
        </aside>
      </div>
    </>
  );
}

async function OverviewTab({
  overview,
  client,
  fye,
  today,
  members,
  contacts,
  services,
  canArchive,
}: {
  overview: ClientOverview;
  client: z.infer<typeof clientSchema>;
  fye: string;
  today: string;
  members: { id: string; name: string }[];
  contacts: Record<string, unknown>[];
  services: ServiceStatus[];
  canArchive: boolean;
}) {
  return (
    <div className="space-y-4">
      <StatusBox waiting={overview.waiting} />
      <BigNumbers clientId={client.id} next={overview.next} openServices={overview.openServices} outstandingFils={overview.outstandingFils} openInvoices={overview.openInvoices} />
      <ServiceStatusList services={services} clientId={client.id} />
      <WhatChanged changes={overview.changes} historyHref={`/clients/${client.id}?tab=history`} />
      <EinvoicingCard clientId={client.id} />
      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title="Contacts" />
          {contacts.length === 0 ? <EmptyState title="No contacts yet">Add one so the client can receive emails.</EmptyState> : (
            <ul className="divide-y divide-divider">
              {contacts.map((c) => (
                <li key={String(c.id)} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-[13px]">
                  <span>
                    <span className="font-medium">{String(c.name)}</span>
                    {c.role ? <span className="text-muted"> · {String(c.role)}</span> : null}
                    {c.is_primary ? <> <Pill tone="green">Main contact</Pill></> : null}
                    <br />
                    <span className="text-muted">{[c.email, c.phone].filter(Boolean).map(String).join(" · ") || "No email or phone"}</span>
                  </span>
                  {canArchive ? (
                    <form action={archiveRowAction}>
                      <input type="hidden" name="table" value="client_contacts" />
                      <input type="hidden" name="id" value={String(c.id)} />
                      <input type="hidden" name="client_id" value={client.id} />
                      <Button type="submit" variant="ghost" className="h-8 text-muted">Archive</Button>
                    </form>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          <details className="border-t border-line px-5 py-3">
            <summary className="cursor-pointer text-[13px] text-muted hover:text-ink">Add a contact</summary>
            <div className="mt-3"><ContactForm clientId={client.id} /></div>
          </details>
        </Card>

      <Card className="h-fit">
        <CardHeader title="Details" />
        <dl className="divide-y divide-divider px-5 text-[14px]">
          <Detail label="Licence type / person type">
            {[client.client_type ? CLIENT_TYPE_LABELS[client.client_type as keyof typeof CLIENT_TYPE_LABELS] : null, client.legal_form ? LEGAL_FORM_LABELS[client.legal_form as keyof typeof LEGAL_FORM_LABELS] : null].filter(Boolean).join(" · ") || "—"}
          </Detail>
          <Detail label="Trade licence">
            <span className="flex flex-wrap items-center gap-2">{client.trade_license_no ?? "—"} {client.trade_license_expiry ? `· expires ${fmtDate(client.trade_license_expiry)}` : ""} {expiryPill(client.trade_license_expiry, today)}</span>
          </Detail>
          <Detail label="Emirates ID / passport">
            <RevealIdentity clientId={client.id} maskedEid={client.emirates_id_masked} maskedPassport={client.passport_masked} />
            <span className="mt-1 flex flex-wrap gap-2 text-[12px] text-muted">
              {client.emirates_id_expiry ? <>EID expires {fmtDate(client.emirates_id_expiry)} {expiryPill(client.emirates_id_expiry, today)}</> : null}
              {client.passport_expiry ? <>Passport expires {fmtDate(client.passport_expiry)} {expiryPill(client.passport_expiry, today)}</> : null}
            </span>
          </Detail>
          <Detail label="CT TRN / VAT TRN"><span className="tabular-nums">{client.ct_trn ?? "—"} / {client.vat_trn ?? "—"}</span></Detail>
          <Detail label="Financial year end">{fye}</Detail>
          <Detail label="Tax treatment">{client.tax_treatment ? TAX_TREATMENT_LABELS[client.tax_treatment as keyof typeof TAX_TREATMENT_LABELS] : "—"}</Detail>
          <Detail label="VAT period">{client.vat_tax_period ? `${client.vat_tax_period === "monthly" ? "Monthly" : "Quarterly"}, starting ${MONTHS[(client.vat_period_start_month ?? 1) - 1]}` : "Not VAT registered"}</Detail>
          <Detail label="Revenue / taxable sales (last 12 months)">
            {client.last_12m_revenue_fils !== null ? formatAed(client.last_12m_revenue_fils) : "—"} / {client.last_12m_taxable_sales_fils !== null ? formatAed(client.last_12m_taxable_sales_fils) : "—"}
          </Detail>
          <Detail label="Group">
            {client.parent ? <>Member of <Link className="underline" href={`/clients/${client.parent.id}`}>{client.parent.legal_name}</Link></> : null}
            {members.length ? <div>Group companies: {members.map((m, i) => <span key={m.id}>{i ? ", " : ""}<Link className="underline" href={`/clients/${m.id}`}>{m.name}</Link></span>)}</div> : null}
            {!client.parent && !members.length ? "—" : null}
          </Detail>
          <Detail label="Address">{client.address ?? "—"}</Detail>
          {client.notes ? <Detail label="Notes"><span className="whitespace-pre-wrap">{client.notes}</span></Detail> : null}
        </dl>
        {canArchive ? (
          <div className="flex justify-end gap-2 border-t border-line px-5 py-3">
            <a href={`/api/clients/${client.id}/export`} className="text-[12px] text-muted underline hover:text-ink">Export all data (data request)</a>
            <form action={archiveRowAction}>
              <input type="hidden" name="table" value="clients" />
              <input type="hidden" name="id" value={client.id} />
              <input type="hidden" name="client_id" value={client.id} />
              <Button type="submit" variant="danger" className="h-8">Archive client</Button>
            </form>
          </div>
        ) : null}
      </Card>
      </div>
    </div>
  );
}

/** All the client's work, one card per service (its status on top), newest first inside. */
function ServicesTab({ tasks, services, clientId, today, assignable }: { tasks: z.infer<typeof taskSchema>[]; services: ServiceStatus[]; clientId: string; today: IsoDate; assignable: AssignTask[] }) {
  const canAssign = new Map(assignable.map((t) => [t.id, t]));
  if (tasks.length === 0) {
    return <Card><EmptyState title="No work for this client yet"><Link className="underline" href={`/tasks/new?client=${clientId}`}>Create a task</Link> or build a proposal.</EmptyState></Card>;
  }
  return (
    <div className="space-y-4">
      {services.map((s) => {
        const list = tasks.filter((t) => t.service.id === s.serviceId);
        return (
          <Card key={s.serviceId}>
            <CardHeader
              title={
                <span className="flex items-center gap-2">
                  <TaxDot tax={s.tax} />
                  {s.code} {s.name}
                </span>
              }
              subtitle={[s.repeats, `${list.length} ${list.length === 1 ? "piece" : "pieces"} of work`].filter(Boolean).join(" · ")}
              action={<Pill tone={s.state === "overdue" ? "red" : s.state === "done" ? "green" : s.state === "due_soon" || s.state === "waiting_on_client" ? "amber" : s.state === "with_fta" ? "blue" : "grey"}>{STATE_LABEL[s.state]}</Pill>}
            />
            <div className="overflow-x-auto">
              <table className="w-full min-w-[600px] text-left">
                <thead className="border-b border-line text-[12px] text-muted"><tr><th className="px-5 py-2 font-medium">Period</th><th className="px-3 py-2 font-medium">Stage</th><th className="px-3 py-2 font-medium">Assignee</th><th className="px-5 py-2 font-medium">Legal deadline</th></tr></thead>
                <tbody>
                  {list.map((t) => {
                    const open = (OPEN_TASK_STATUSES as readonly string[]).includes(t.status);
                    const days = open && t.legal_deadline && isIsoDate(t.legal_deadline) ? daysBetween(today, t.legal_deadline) : null;
                    const assignTask = canAssign.get(t.id);
                    return (
                      <tr key={t.id} className="border-b border-line last:border-0 hover:bg-hover/50">
                        <td className="px-5 py-2.5"><Link href={`/tasks/${t.id}`} className="font-medium hover:underline">{t.period_label ? <><span className="sr-only">{s.name} · </span>{t.period_label}</> : s.name}</Link></td>
                        <td className="px-3 py-2.5"><Pill tone={open ? "grey" : "green"}>{t.stage}</Pill></td>
                        <td className="px-3 py-2.5 text-[13px]">
                          <span className="flex flex-wrap items-baseline gap-x-2">
                            {t.assignee?.full_name ?? "—"}
                            {assignTask ? <AssignButton tasks={[assignTask]} look="link" name={assignTask.title} /> : null}
                          </span>
                        </td>
                        <td className="px-5 py-2.5 text-[13px]"><span className="flex items-center gap-2">{fmtDate(t.legal_deadline)}{days !== null && days < 0 ? <Pill tone="red">Overdue</Pill> : null}{open ? <PriorityPill priority={t.priority} /> : null}</span>{open && t.due_on ? <span className="block text-[12px] text-muted">Finish by {fmtDate(t.due_on)}</span> : null}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        );
      })}
    </div>
  );
}

/** Every CT and VAT calculation made for this client, by return. */
async function CalculationsTab({ rows, tasks, clientId }: { rows: z.infer<typeof calcSchema>[]; tasks: z.infer<typeof taskSchema>[]; clientId: string }) {
  const supabase = await createClient();
  const people = new Set(rows.flatMap((r) => [r.prepared_by, r.reviewed_by]).filter((x): x is string => Boolean(x)));
  const docIds = [...new Set(rows.flatMap((r) => r.input_document_ids ?? []))];
  const [names, docs] = await Promise.all([
    people.size ? supabase.from("profiles").select("id, full_name").in("id", [...people]) : Promise.resolve({ data: [], error: null }),
    docIds.length ? supabase.from("client_documents").select("id, doc_type, file_name").eq("client_id", clientId).in("id", docIds).is("archived_at", null) : Promise.resolve({ data: [], error: null }),
  ]);
  const nameOf = new Map(rowsOf(names).map((p) => [String(p.id), String(p.full_name)]));
  const documents = new Map(rowsOf(docs).map((d) => [String(d.id), { name: String(d.file_name ?? d.doc_type) }]));
  const calcRows: CalcRow[] = rows.map((r) => ({
    id: r.id,
    taskId: r.task_id,
    type: r.type,
    version: r.version,
    status: r.status as CalcStatus,
    savedAt: r.created_at,
    preparedBy: r.prepared_by ? (nameOf.get(r.prepared_by) ?? null) : null,
    reviewedBy: r.reviewed_by ? (nameOf.get(r.reviewed_by) ?? null) : null,
    reviewedAt: r.reviewed_at,
    reviewComment: r.review_comment,
    figures: calcFigures(r.result_json),
    documentIds: r.input_document_ids ?? [],
    task: r.task ? { period: r.task.period_label, filed: r.task.filed_at !== null, service: r.task.service?.short_name ?? (r.type === "vat" ? "VAT return" : "Corporate Tax return"), tax: r.type === "vat" ? "VAT" : "CT" } : null,
  }));
  const withCalc = new Set(rows.map((r) => r.task_id));
  const waiting: ReturnWithoutCalc[] = tasks
    .filter((t) => CALC_SERVICES.has(t.service.code) && (OPEN_TASK_STATUSES as readonly string[]).includes(t.status) && !withCalc.has(t.id))
    .map((t) => ({ taskId: t.id, title: t.period_label ? `${t.service.short_name} · ${t.period_label}` : t.service.short_name, tax: t.service.tax === "VAT" ? "VAT" : "CT" }));
  return <ClientCalculations groups={groupCalculations(calcRows)} waiting={waiting} documents={documents} />;
}

async function DocumentsTab({ clientId, today, canArchive }: { clientId: string; today: string; canArchive: boolean }) {
  const supabase = await createClient();
  const { data, error: readError } = await supabase
    .from("client_documents")
    .select("id, doc_type, file_name, expiry_date, received_at, uploader:profiles!client_documents_uploaded_by_fkey(full_name)")
    .eq("client_id", clientId)
    .is("archived_at", null)
    .order("received_at", { ascending: false });
  if (readError) throw readError; // never show "nothing" because a read failed
  const docs = data ?? [];
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Documents" subtitle="Stored privately. Links open for 10 minutes." />
        {docs.length === 0 ? <EmptyState title="No documents yet" /> : (
          <ul className="divide-y divide-divider">
            {docs.map((d) => {
              const expiry = d.expiry_date ? String(d.expiry_date) : null;
              const uploader = (d.uploader as { full_name?: string } | null)?.full_name;
              return (
                <li key={String(d.id)} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                  <div>
                    <a href={`/api/documents/${String(d.id)}`} target="_blank" rel="noreferrer" className="font-medium hover:underline">{String(d.doc_type)}</a>
                    <span className="text-[13px] text-muted"> · {String(d.file_name ?? "")}</span>
                    <p className="text-[12px] text-muted">Received {fmtDateTime(String(d.received_at))}{uploader ? ` by ${uploader}` : ""}</p>
                  </div>
                  <div className="flex items-center gap-2 text-[13px]">
                    {expiry ? <span>Expires {fmtDate(expiry)}</span> : null}
                    {expiryPill(expiry, today)}
                    {canArchive ? (
                      <form action={archiveRowAction}>
                        <input type="hidden" name="table" value="client_documents" />
                        <input type="hidden" name="id" value={String(d.id)} />
                        <input type="hidden" name="client_id" value={clientId} />
                        <Button type="submit" variant="ghost" className="h-8 text-muted">Archive</Button>
                      </form>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      <Card><CardHeader title="Upload a document" /><div className="p-5"><DocumentUploadForm clientId={clientId} /></div></Card>
    </div>
  );
}

async function CommunicationTab({ clientId }: { clientId: string }) {
  const supabase = await createClient();
  const { data, error: readError } = await supabase
    .from("communications")
    .select("id, channel, direction, summary, at, by:profiles!communications_by_user_fkey(full_name)")
    .eq("client_id", clientId)
    .is("archived_at", null)
    .order("at", { ascending: false })
    .limit(200);
  if (readError) throw readError; // never show "nothing" because a read failed
  const CH: Record<string, string> = { email: "Email", call: "Call", whatsapp: "WhatsApp", meeting: "Meeting" };
  return (
    <Card>
      <div id="log-contact" className="scroll-mt-6 border-b border-line p-5"><CommunicationForm clientId={clientId} /></div>
      {(data ?? []).length === 0 ? <EmptyState title="Nothing logged yet" /> : (
        <ul className="divide-y divide-divider">
          {(data ?? []).map((c) => (
            <li key={String(c.id)} className="px-5 py-3">
              <p className="text-[13px] text-muted">
                <Pill>{CH[String(c.channel)] ?? String(c.channel)}</Pill> {c.direction === "incoming" ? "From client" : "To client"} · {fmtDateTime(String(c.at))} · {(c.by as { full_name?: string } | null)?.full_name ?? "System"}
              </p>
              <p className="mt-1">{String(c.summary)}</p>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

async function FeesTab({ clientId }: { clientId: string }) {
  const supabase = await createClient();
  const [proposals, invoices] = await Promise.all([
    supabase.from("proposals").select("id, ref_no, status, total_fils, payment_term, created_at").eq("client_id", clientId).is("archived_at", null).order("created_at", { ascending: false }),
    supabase.from("invoices").select("id, invoice_no, description, status, total_fils, due_at, issued_at").eq("client_id", clientId).is("archived_at", null).order("created_at", { ascending: false }),
  ]);
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Proposals" />
        {rowsOf(proposals).length === 0 ? <EmptyState title="No proposals yet" /> : (
          <ul className="divide-y divide-divider">
            {rowsOf(proposals).map((p) => (
              <li key={String(p.id)} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-[13px]">
                <Link href={`/proposals/${String(p.id)}`} className="font-medium hover:underline">{String(p.ref_no)}</Link>
                <span className="flex items-center gap-2"><Pill>{String(p.status).replace(/_/g, " ")}</Pill>{formatAed(Number(p.total_fils))}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card>
        <CardHeader title="Invoices" action={<Link href={`/payments/new?client=${clientId}`} className="text-[13px] font-medium text-azure-strong hover:underline">New invoice</Link>} />
        {rowsOf(invoices).length === 0 ? <EmptyState title="No invoices yet" /> : (
          <ul className="divide-y divide-divider">
            {rowsOf(invoices).map((i) => (
              <li key={String(i.id)} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-[13px]">
                <Link href={`/payments/${String(i.id)}`} className="hover:underline"><span className="font-medium">{i.invoice_no ? String(i.invoice_no) : "Not raised yet"}</span> · {String(i.description)}</Link>
                <span className="flex items-center gap-2"><Pill tone={i.status === "received" ? "green" : i.status === "overdue" ? "red" : "grey"}>{String(i.status).replace(/_/g, " ")}</Pill>{formatAed(Number(i.total_fils))}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

async function HistoryTab({ clientId }: { clientId: string }) {
  const supabase = await createClient();
  const [{ data, error }, people] = await Promise.all([supabase.rpc("client_history", { p_client_id: clientId }), supabase.from("profiles").select("id, full_name")]);
  if (error) throw error;
  const names = new Map(rowsOf(people).map((p) => [String(p.id), String(p.full_name)]));
  const rows = ((data ?? []) as { id: string; at: string; action: string; entity: string; user_id: string | null; before: Record<string, unknown> | null; after: Record<string, unknown> | null }[]).map((r) => ({
    ...r,
    user_name: r.user_id ? (names.get(r.user_id) ?? "Former staff member") : null,
  }));
  return <Card><CardHeader title="History" subtitle="Every change to this client, its contacts, documents and ID numbers, including who viewed the full ID numbers." /><HistoryList rows={rows} showEntity names={names} /></Card>;
}

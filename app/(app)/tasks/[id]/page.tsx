import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ClientCrumbs, ClientIdentity, ClientTabs } from "@/components/clients/ClientProfileHeader";
import { CommunicationForm, DocumentUploadForm } from "@/components/clients/ClientSubForms";
import { HistoryList } from "@/components/history/HistoryList";
import { AssignButton } from "@/components/tasks/AssignDialog";
import { PriorityPill } from "@/components/tasks/PriorityPill";
import { SendReminder } from "@/components/tasks/SendReminder";
import { AddChecklistItem, ChecklistItem, CommentForm, SkipOrStop, StageBar, TaskButtons, TaskDetailsForm } from "@/components/tasks/TaskControls";
import { ButtonLink, Card, CardHeader, EmptyState, Pill, TaxDot, UnconfirmedTag } from "@/components/ui/basics";
import { FormMessage } from "@/components/ui/form";
import { getCurrentUser } from "@/lib/auth/session";
import { staffOptions } from "@/lib/data/lookups";
import { loadCalendar, loadTaxRules } from "@/lib/data/rules";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { dubaiToday, isIsoDate, isWorkingDay } from "@/lib/tax-rules/dates";
import { penaltyAtRisk } from "@/lib/tax-rules/penalties";
import { taskTimeline } from "@/lib/tax-rules/timeline";
import type { CalculationResult } from "@/lib/calculator/result";
import { formatAed } from "@/lib/money";
import { rowsOf } from "@/lib/data/must";
import { isAssignable } from "@/lib/team/assign";

export const metadata: Metadata = { title: "Task" };

const taskSchema = z.object({
  id: z.uuid(),
  client_id: z.uuid(),
  stage: z.string(),
  status: z.string(),
  period_label: z.string().nullable(),
  period_start: z.string().nullable(),
  period_end: z.string().nullable(),
  event_date: z.string().nullable(),
  legal_deadline: z.string().nullable(),
  legal_deadline_source: z.string(),
  legal_deadline_rule_key: z.string().nullable(),
  expected_end: z.string().nullable(),
  due_on: z.string().nullable(),
  priority: z.enum(["normal", "high", "urgent"]),
  started_at: z.string(),
  fta_reference: z.string().nullable(),
  fta_query_reply_by: z.string().nullable(),
  notes: z.string().nullable(),
  assignee_id: z.string().nullable(),
  reviewer_id: z.string().nullable(),
  recurrence_id: z.string().nullable(),
  filed_at: z.string().nullable(),
  reviewer_signed_off_at: z.string().nullable(),
  hold_until_paid: z.boolean(),
  skip_reason: z.string().nullable(),
  draft_sent_at: z.string().nullable(),
  client: z.object({
    legal_name: z.string(),
    trade_name: z.string().nullable(),
    status: z.string(),
    ct_trn: z.string().nullable(),
    vat_trn: z.string().nullable(),
    owner: z.object({ full_name: z.string() }).nullable(),
  }),
  service: z.object({
    code: z.string(),
    short_name: z.string(),
    tax: z.enum(["CT", "VAT", "TP", "EINV", "P2"]),
    tracker: z.object({ code: z.string(), stages: z.array(z.string()), expected_days: z.number().nullable(), warn_day: z.number().nullable(), escalate_day: z.number().nullable() }),
  }),
  assignee: z.object({ full_name: z.string() }).nullable(),
  reviewer: z.object({ full_name: z.string() }).nullable(),
  signer: z.object({ full_name: z.string() }).nullable(),
});

export default async function TaskPage({ params, searchParams }: PageProps<"/tasks/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  if (!z.uuid().safeParse(id).success) notFound();
  const user = await getCurrentUser();
  const supabase = await createClient();

  const { data: raw, error: taskError } = await supabase
    .from("tasks")
    .select(
      "*, client:clients!tasks_client_id_fkey(legal_name, trade_name, status, ct_trn, vat_trn, owner:profiles!clients_owner_id_fkey(full_name)), " +
        "service:services!tasks_service_id_fkey(code, short_name, tax, tracker:tracker_types(code, stages, expected_days, warn_day, escalate_day)), " +
        "assignee:profiles!tasks_assignee_id_fkey(full_name), reviewer:profiles!tasks_reviewer_id_fkey(full_name), signer:profiles!tasks_reviewer_signed_off_by_fkey(full_name)",
    )
    .eq("id", id)
    .is("archived_at", null)
    .maybeSingle();
  if (taskError) throw taskError;
  if (!raw) notFound();
  const t = taskSchema.parse(raw);

  const calcType = t.service.code === "CT-1.4" ? "ct" : t.service.code === "VAT-2.4" ? "vat" : null;
  const [checklist, comments, comms, history, people, staff, rules, cal, calcs] = await Promise.all([
    supabase.from("task_checklist").select("id, label, kind, required, received").eq("task_id", id).is("archived_at", null).order("sort_order"),
    supabase.from("task_comments").select("id, body, created_at, user_id").eq("task_id", id).is("archived_at", null).order("created_at"),
    supabase.from("communications").select("id, channel, summary, at").eq("task_id", id).is("archived_at", null).order("at", { ascending: false }),
    supabase.rpc("task_history", { p_task_id: id }),
    supabase.from("profiles").select("id, full_name"),
    staffOptions(),
    loadTaxRules(supabase),
    loadCalendar(supabase),
    calcType
      ? supabase.from("calculations").select("id, version, status, result_json, reviewed_by, reviewed_at").eq("task_id", id).eq("type", calcType).is("archived_at", null).order("version", { ascending: false })
      : Promise.resolve({ data: [] as { id: string; version: number; status: string; result_json: unknown; reviewed_by: string | null; reviewed_at: string | null }[] }),
  ]);
  const latestCalc = rowsOf(calcs)[0] ?? null;
  const approvedCalc = latestCalc?.status === "approved" ? latestCalc : null;
  const approvedResult = (approvedCalc?.result_json ?? null) as CalculationResult | null;
  const names = new Map(rowsOf(people).map((p) => [String(p.id), String(p.full_name)]));
  const today = dubaiToday();
  const finished = ["done", "closed", "skipped"].includes(t.status);
  const tl = taskTimeline({
    today,
    startedAt: isIsoDate(t.started_at) ? t.started_at : today,
    expectedDays: t.service.tracker.expected_days,
    warnDay: t.service.tracker.warn_day,
    escalateDay: t.service.tracker.escalate_day,
    legalDeadline: t.legal_deadline && isIsoDate(t.legal_deadline) ? t.legal_deadline : null,
    finished,
  });
  const rule = t.legal_deadline_rule_key ? rules.find((r) => r.key === t.legal_deadline_rule_key) : null;
  const unconfirmed = t.legal_deadline_source === "rule" && rules.filter((r) => r.key === t.legal_deadline_rule_key).some((r) => !r.confirmedByTaxTeam);
  const nonWorking = t.legal_deadline && isIsoDate(t.legal_deadline) ? !isWorkingDay(t.legal_deadline, cal.calendar) : false;
  const penalty = !finished && t.legal_deadline && isIsoDate(t.legal_deadline) ? penaltyAtRisk(t.service.code, t.legal_deadline, rules) : { kind: "none" as const };
  const items = rowsOf(checklist);
  const missing = items.filter((i) => !i.received).length;
  const stages = t.service.tracker.stages;
  const finalStage = stages[stages.length - 1] ?? "Done";
  const isReturn = t.service.tracker.code === "return";
  const canAssign = user.role !== "staff";
  const canSignOff = (user.id === t.reviewer_id && user.id !== t.assignee_id) || user.role !== "staff";
  const historyRows = (rowsOf(history) as { id: string; at: string; action: string; entity: string; user_id: string | null; before: Record<string, unknown> | null; after: Record<string, unknown> | null; via: string | null }[]).map(
    (r) => ({ ...r, user_name: r.user_id ? (names.get(r.user_id) ?? "Former staff member") : null }),
  );

  return (
    <>
      {sp.created === "1" ? <div className="mb-4"><FormMessage tone="success">Task created. The checklist was copied from the service.</FormMessage></div> : null}

      {/* one client profile: this piece of work sits under the client's Services tab */}
      <ClientCrumbs
        client={{ id: t.client_id, ...t.client }}
        trail={[{ label: "Services", href: `/clients/${t.client_id}?tab=services` }, { label: t.period_label ? `${t.service.short_name} · ${t.period_label}` : t.service.short_name }]}
      />
      <ClientIdentity client={{ id: t.client_id, ...t.client }} compact />
      <ClientTabs clientId={t.client_id} current="services" />

      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2.5 text-[21px] font-semibold tracking-tight">
            <TaxDot tax={t.service.tax} className="size-2.5" />
            {t.service.short_name}
            {t.period_label ? <span className="font-normal text-muted">· {t.period_label}</span> : null}
          </h1>
          <div className="mt-1.5 flex flex-wrap gap-2">
            <Pill tone={finished ? "green" : t.status === "with_fta" ? "amber" : "grey"}>{t.status.replace(/_/g, " ")}</Pill>
            {finished ? null : <PriorityPill priority={t.priority} />}
            {t.hold_until_paid ? <Pill tone="amber">Hold until paid</Pill> : null}
            {t.client.status === "not_responding" ? <Pill tone="red">Client not responding</Pill> : null}
            {t.status === "skipped" ? <Pill>Skipped: {t.skip_reason}</Pill> : null}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {canAssign && isAssignable(t) ? (
            <AssignButton
              tasks={[{ id, title: [t.client.legal_name, t.service.short_name, t.period_label].filter(Boolean).join(" · "), assigneeId: t.assignee_id, legalDeadline: t.legal_deadline, dueOn: t.due_on, priority: t.priority }]}
            />
          ) : null}
          {t.service.code === "CT-1.4" || t.service.code === "VAT-2.4" ? (
            <ButtonLink href={`/tasks/${id}/calculator`} variant="primary">Open calculator</ButtonLink>
          ) : null}
        </div>
      </div>

      <Card className="mb-5 p-5">
        <StageBar taskId={id} stages={stages} current={t.stage} locked={t.filed_at !== null || t.status === "skipped"} />
      </Card>

      <div className="grid gap-5 lg:grid-cols-[1.5fr_1fr]">
        <div className="space-y-5">
          <Card>
            <CardHeader title="Timeline" />
            <dl className="grid gap-4 p-5 sm:grid-cols-2">
              <div>
                <dt className="text-[12px] text-muted">Time on this</dt>
                <dd className="mt-1"><Pill tone={tl.dayTone}>{tl.dayLabel}</Pill> <span className="text-[12px] text-muted">since {fmtDate(t.started_at)}</span></dd>
              </div>
              <div>
                <dt className="text-[12px] text-muted">Expected end</dt>
                <dd className="mt-1">{fmtDate(t.expected_end ?? tl.expectedEnd)}</dd>
              </div>
              {t.due_on ? (
                <div className="sm:col-span-2">
                  <dt className="text-[12px] text-muted">Finish by (our own date)</dt>
                  <dd className="mt-1 flex flex-wrap items-center gap-2">
                    {fmtDate(t.due_on)}
                    {!finished && t.due_on < today ? <Pill tone="red">Passed</Pill> : null}
                  </dd>
                </div>
              ) : null}
              <div className="sm:col-span-2">
                <dt className="text-[12px] text-muted">Legal deadline</dt>
                <dd className="mt-1 flex flex-wrap items-center gap-2">
                  {t.legal_deadline ? (
                    <>
                      <span className="text-[16px] font-semibold">{fmtDate(t.legal_deadline)}</span>
                      {tl.deadlineLabel ? <Pill tone={tl.deadlineTone}>{tl.deadlineLabel}</Pill> : null}
                      {unconfirmed ? <UnconfirmedTag /> : null}
                      {t.legal_deadline_source === "manual" ? <Pill>Entered by hand</Pill> : null}
                      {nonWorking ? <Pill tone="amber">Falls on a non-working day</Pill> : null}
                    </>
                  ) : (
                    <span className="text-muted">No legal deadline. Enter one by hand below if there is one.</span>
                  )}
                </dd>
                {rule ? (
                  <p className="mt-1 text-[12px] text-muted">
                    From: {rule.name} ({rule.legalReference}){rule.sourceUrl ? <> · <a className="underline" href={rule.sourceUrl} target="_blank" rel="noreferrer">Source</a></> : null}
                  </p>
                ) : null}
                {penalty.kind === "amount" || penalty.kind === "right_lost" ? <p className="mt-2"><Pill tone="red">{penalty.text}</Pill></p> : null}
              </div>
              {t.fta_query_reply_by ? (
                <div className="sm:col-span-2">
                  <dt className="text-[12px] text-muted">FTA query: reply by</dt>
                  <dd className="mt-1">{fmtDate(t.fta_query_reply_by)}</dd>
                </div>
              ) : null}
            </dl>
          </Card>

          <Card>
            <CardHeader title="Checklist" subtitle={`${items.length - missing} of ${items.length} received`} />
            {items.length === 0 ? (
              <EmptyState title="No checklist for this service" />
            ) : (
              <ul className="divide-y divide-divider">
                {items.map((i) => (
                  <ChecklistItem key={String(i.id)} id={String(i.id)} taskId={id} label={String(i.label)} required={i.required === true} received={i.received === true} />
                ))}
              </ul>
            )}
            <div className="space-y-4 border-t border-line p-5">
              <AddChecklistItem taskId={id} />
              <details>
                <summary className="cursor-pointer text-[13px] text-muted hover:text-ink">Attach a received file</summary>
                <div className="mt-3">
                  <DocumentUploadForm clientId={t.client_id} taskId={id} checklist={items.filter((i) => !i.received).map((i) => ({ id: String(i.id), label: String(i.label) }))} defaultType="Other" />
                </div>
              </details>
            </div>
          </Card>

          <Card>
            <CardHeader title="Comments" />
            {rowsOf(comments).length === 0 ? null : (
              <ul className="divide-y divide-divider">
                {rowsOf(comments).map((c) => (
                  <li key={String(c.id)} className="px-5 py-3">
                    <p className="text-[12px] text-muted">{names.get(String(c.user_id)) ?? "Someone"} · {fmtDateTime(String(c.created_at))}</p>
                    <p className="mt-0.5 whitespace-pre-wrap">{String(c.body)}</p>
                  </li>
                ))}
              </ul>
            )}
            <div className="border-t border-line p-5"><CommentForm taskId={id} /></div>
          </Card>

          <Card>
            <CardHeader title="Communication log" />
            {rowsOf(comms).length === 0 ? null : (
              <ul className="divide-y divide-divider">
                {rowsOf(comms).map((c) => (
                  <li key={String(c.id)} className="px-5 py-3 text-[13px]"><span className="text-muted">{fmtDateTime(String(c.at))} · {String(c.channel)}</span><br />{String(c.summary)}</li>
                ))}
              </ul>
            )}
            <div className="border-t border-line p-5"><CommunicationForm clientId={t.client_id} taskId={id} /></div>
          </Card>

          <Card>
            <CardHeader title="History" />
            <HistoryList rows={historyRows} showEntity names={names} />
          </Card>
        </div>

        <div className="space-y-5">
          <Card>
            <CardHeader title="Actions" />
            <div className="p-5">
              <TaskButtons
                taskId={id}
                isReturn={isReturn}
                canSignOff={canSignOff}
                signedOff={t.reviewer_signed_off_at !== null}
                canFile={!finished && t.filed_at === null && t.stage !== finalStage}
                finalStage={finalStage}
                missingCount={missing}
                calculation={calcType ? { approved: approvedCalc !== null } : undefined}
              />
              <dl className="mt-4 space-y-1 text-[13px]">
                <div><dt className="inline text-muted">Assignee: </dt><dd className="inline">{t.assignee?.full_name ?? "Unassigned"}</dd></div>
                <div><dt className="inline text-muted">Reviewer: </dt><dd className="inline">{t.reviewer?.full_name ?? "None"}</dd></div>
                <div>
                  <dt className="inline text-muted">Sign-off: </dt>
                  <dd className="inline">{t.reviewer_signed_off_at ? `${t.signer?.full_name ?? "Reviewer"}, ${fmtDateTime(t.reviewer_signed_off_at)}` : "Not yet"}</dd>
                </div>
                {t.draft_sent_at ? <div><dt className="inline text-muted">Draft sent: </dt><dd className="inline">{fmtDateTime(t.draft_sent_at)}</dd></div> : null}
                {t.filed_at ? <div><dt className="inline text-muted">Filed: </dt><dd className="inline">{fmtDateTime(t.filed_at)}</dd></div> : null}
              </dl>
              {finished ? null : <SendReminder taskId={id} people={staff} assigneeId={t.assignee_id} />}
            </div>
          </Card>
          {calcType ? (
            <Card>
              <CardHeader title="Calculation" subtitle={latestCalc ? `Version ${latestCalc.version}` : "Not started"} />
              <div className="space-y-3 p-5 text-[13px]" data-testid="task-calculation">
                {approvedResult ? (
                  <>
                    <dl className="space-y-2">
                      {approvedResult.ct ? (
                        <div className="flex items-baseline justify-between gap-3">
                          <dt className="text-muted">Corporate tax payable</dt>
                          <dd className="text-[16px] font-semibold tabular-nums">{formatAed(Math.round(approvedResult.ct.taxAed * 100))}</dd>
                        </div>
                      ) : null}
                      {approvedResult.vat ? (
                        <div className="flex items-baseline justify-between gap-3">
                          <dt className="text-muted">{approvedResult.vat.payableAed >= 0 ? "VAT payable" : "VAT refundable"}</dt>
                          <dd className="text-[16px] font-semibold tabular-nums">{formatAed(Math.round(Math.abs(approvedResult.vat.payableAed) * 100))}</dd>
                        </div>
                      ) : null}
                    </dl>
                    <p className="text-muted">
                      Approved by {approvedCalc?.reviewed_by ? (names.get(approvedCalc.reviewed_by) ?? "the reviewer") : "the reviewer"}
                      {approvedCalc?.reviewed_at ? `, ${fmtDateTime(approvedCalc.reviewed_at)}` : ""}.
                    </p>
                    <p className="flex flex-wrap gap-x-3 gap-y-1">
                      <a className="font-medium text-azure-strong underline" href={`/api/calculations/${approvedCalc?.id}/xlsx`}>Working papers (Excel)</a>
                      <a className="font-medium text-azure-strong underline" href={`/api/calculations/${approvedCalc?.id}/pdf`} target="_blank" rel="noreferrer">Report (PDF)</a>
                    </p>
                  </>
                ) : (
                  <p className="text-muted">
                    {latestCalc
                      ? latestCalc.status === "in_review"
                        ? "With the reviewer. The figures appear here once it is approved."
                        : "Draft. The figures appear here once the reviewer approves it."
                      : "No calculation yet. Open the calculator to start one."}
                  </p>
                )}
                <ButtonLink href={`/tasks/${id}/calculator`} variant="secondary">Open calculator</ButtonLink>
              </div>
            </Card>
          ) : null}
          <Card>
            <CardHeader title="Details" />
            <div className="p-5">
              <TaskDetailsForm task={t} staff={staff} canAssign={canAssign} />
            </div>
          </Card>
          {!finished && t.filed_at === null ? (
            <Card>
              <CardHeader title="Skip or stop" subtitle="A reason is always required." />
              <div className="p-5"><SkipOrStop taskId={id} recurrenceId={t.recurrence_id} /></div>
            </Card>
          ) : null}
        </div>
      </div>
    </>
  );
}

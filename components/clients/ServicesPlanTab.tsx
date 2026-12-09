"use client";

import { useState } from "react";
import { Button, Pill, TaxDot, UnconfirmedTag, cx } from "@/components/ui/basics";
import { Field, FormMessage, Input, Select } from "@/components/ui/form";
import {
  TAX_GROUP_LABELS,
  buildClientPlan,
  needsEventDate,
  planOptions,
  planSummary,
  type LastPeriod,
  type PlanContext,
  type PlanDeadline,
  type PlanRow,
  type PlanService,
  type ServiceTax,
} from "@/lib/clients/plan";
import { formatDate, isIsoDate } from "@/lib/tax-rules/dates";

/** The client fields a plan depends on, as typed so far on the Tax tab. */
export interface PlanClientFields {
  financial_year_end_month: string;
  financial_year_end_day: string;
  vat_tax_period: string;
  vat_period_start_month: string;
}

export const PLAN_CLIENT_FIELDS: readonly (keyof PlanClientFields)[] = ["financial_year_end_month", "financial_year_end_day", "vat_tax_period", "vat_period_start_month"];

type Mode = "start" | "proposal";

interface Choice {
  eventDate: string;
  manualDeadline: string;
  /** null = the default (create the just-ended period's return now if it isn't due yet) */
  includeLast: boolean | null;
}

const TAX_ORDER: readonly ServiceTax[] = ["CT", "VAT", "TP", "EINV", "P2"];
const date = (v: string) => (isIsoDate(v) ? v : null);
const whole = (v: string) => (/^\d{1,2}$/.test(v.trim()) ? Number(v) : null);
const nice = (d: PlanDeadline) => formatDate(d.date);

export function ServicesPlanTab({
  ctx,
  staff,
  client,
  serverErrors,
  onGoToTax,
}: {
  ctx: PlanContext;
  staff: { value: string; label: string }[];
  client: PlanClientFields;
  serverErrors?: string[];
  onGoToTax: () => void;
}) {
  const [mode, setMode] = useState<Mode>("start");
  const [ticked, setTicked] = useState<Record<string, Choice>>({});
  const chosen = ctx.services.filter((s) => ticked[s.id]);
  const choice = (id: string): Choice => ticked[id] ?? { eventDate: "", manualDeadline: "", includeLast: null };
  const update = (id: string, patch: Partial<Choice>) => setTicked((t) => ({ ...t, [id]: { ...choice(id), ...patch } }));
  const toggle = (id: string, on: boolean) =>
    setTicked((t) => {
      const next = { ...t };
      if (on) next[id] = { eventDate: "", manualDeadline: "", includeLast: null };
      else delete next[id];
      return next;
    });

  // the same function the server runs on save, so the preview is what gets created
  const vatPeriod = client.vat_tax_period === "monthly" || client.vat_tax_period === "quarterly" ? client.vat_tax_period : null;
  const plan = buildClientPlan({
    choices: chosen.map((s) => {
      const c = choice(s.id);
      return { serviceId: s.id, eventDate: date(c.eventDate), manualDeadline: date(c.manualDeadline), includeLast: c.includeLast };
    }),
    services: ctx.services,
    client: {
      financial_year_end_month: whole(client.financial_year_end_month),
      financial_year_end_day: whole(client.financial_year_end_day),
      vat_tax_period: vatPeriod,
      vat_period_start_month: vatPeriod ? whole(client.vat_period_start_month) : null,
    },
    today: ctx.today,
    rules: ctx.rules,
    options: planOptions(ctx),
  });
  const problemFor = (id: string) => plan.problems.find((p) => p.serviceId === id)?.message ?? null;
  const lastFor = (id: string) => plan.lastPeriods.find((l) => l.serviceId === id) ?? null;

  const payload = chosen.map((s) => {
    const c = choice(s.id);
    return { service_id: s.id, event_date: c.eventDate, manual_deadline: c.manualDeadline, include_last: c.includeLast };
  });

  return (
    <div className="space-y-5">
      <input type="hidden" name="plan_mode" value={chosen.length ? mode : "none"} />
      <input type="hidden" name="plan_services" value={JSON.stringify(payload)} />
      {serverErrors?.length ? <FormMessage tone="error">{serverErrors.join(" ")}</FormMessage> : null}

      <div role="radiogroup" aria-label="When the work starts" className="grid gap-3 sm:grid-cols-2">
        <ModeCard
          checked={mode === "start"}
          onSelect={() => setMode("start")}
          title="Work is agreed: start it now"
          text="Adding the client creates the tasks and the repeating returns straight away (e.g. a client moving over from Excel). Fees come from a proposal later."
        />
        <ModeCard
          checked={mode === "proposal"}
          onSelect={() => setMode("proposal")}
          title="Send a proposal first"
          text="After saving, the proposal builder opens with these services ticked. The work is set up when the client accepts."
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(300px,380px)]">
        <div className="space-y-4">
          {TAX_ORDER.map((tax) => {
            const list = ctx.services.filter((s) => s.tax === tax);
            if (list.length === 0) return null;
            const onHold = list.every((s) => !s.enabled);
            return (
              <div key={tax} role="group" aria-label={TAX_GROUP_LABELS[tax]} className="rounded-[12px] border border-line">
                <div className="flex items-center gap-2 border-b border-line px-4 py-2.5 text-[13.5px] font-semibold">
                  <TaxDot tax={tax} />
                  {TAX_GROUP_LABELS[tax]}
                  {onHold ? <Pill>On hold</Pill> : null}
                </div>
                <ul className="divide-y divide-line">
                  {list.map((s) => (
                    <ServiceItem
                      key={s.id}
                      s={s}
                      on={Boolean(ticked[s.id])}
                      showDetails={mode === "start"}
                      choice={choice(s.id)}
                      problem={problemFor(s.id)}
                      last={lastFor(s.id)}
                      onToggle={(on) => toggle(s.id, on)}
                      onChange={(patch) => update(s.id, patch)}
                      onGoToTax={onGoToTax}
                    />
                  ))}
                </ul>
              </div>
            );
          })}
        </div>

        <aside aria-label="The plan" className="h-fit rounded-[12px] border border-line bg-canvas lg:sticky lg:top-[calc(var(--shell-top)+16px)]">
          <div className="border-b border-line px-4 py-3">
            <h3 className="text-[14px] font-semibold">The plan</h3>
            <p className="text-[12.5px] text-muted">
              {chosen.length === 0
                ? "Tick the services this client takes."
                : mode === "start"
                  ? `When you press "Add client": ${planSummary(plan.tasks.length, plan.recurrences.length)}.`
                  : "Nothing is created until the client accepts the proposal."}
            </p>
          </div>
          {chosen.length === 0 ? (
            <p className="px-4 py-5 text-[13px] text-muted">The plan shows here: each task, its legal deadline from the tax rules, and the returns that repeat.</p>
          ) : mode === "proposal" ? (
            <ProposalNote count={chosen.length} problems={plan.problems.map((p) => p.message)} />
          ) : (
            <>
              <ul className="divide-y divide-line">
                {plan.rows.map((r, i) => (
                  <PlanRowItem key={`${r.serviceId}-${r.kind}-${i}`} r={r} />
                ))}
              </ul>
              {plan.problems.length ? (
                <div className="border-t border-line px-4 py-3">
                  <FormMessage tone="error">Fix these before adding the client: {plan.problems.map((p) => p.message).join(" ")}</FormMessage>
                </div>
              ) : null}
              <div className="space-y-3 border-t border-line px-4 py-3">
                <p className="text-[12px] text-muted">Tasks go to the client&apos;s owner (Company tab). Each one gets the service&apos;s checklist of documents.</p>
                <Field label="Reviewer for these tasks (optional)" htmlFor="plan_reviewer_id" hint="Signs the work off before it can be filed.">
                  <Select id="plan_reviewer_id" name="plan_reviewer_id" defaultValue="">
                    <option value="">None</option>
                    {staff.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}

function ModeCard({ checked, onSelect, title, text }: { checked: boolean; onSelect: () => void; title: string; text: string }) {
  return (
    <label className={cx("flex cursor-pointer gap-3 rounded-[12px] border p-4", checked ? "border-ink bg-card" : "border-line bg-canvas hover:border-line-strong")}>
      <input type="radio" name="plan_mode_choice" className="mt-1" checked={checked} onChange={onSelect} />
      <span>
        <span className="block text-[14px] font-semibold">{title}</span>
        <span className="mt-0.5 block text-[12.5px] text-muted">{text}</span>
      </span>
    </label>
  );
}

function ServiceItem({
  s,
  on,
  showDetails,
  choice,
  problem,
  last,
  onToggle,
  onChange,
  onGoToTax,
}: {
  s: PlanService;
  on: boolean;
  showDetails: boolean;
  choice: Choice;
  problem: string | null;
  last: LastPeriod | null;
  onToggle: (on: boolean) => void;
  onChange: (patch: Partial<Choice>) => void;
  onGoToTax: () => void;
}) {
  const required = s.checklist.filter((i) => i.required).length;
  return (
    <li className={cx("px-4 py-2.5", on && "bg-canvas")}>
      <label className={cx("flex items-start gap-2.5 text-[13.5px]", s.enabled ? "cursor-pointer" : "cursor-not-allowed")}>
        <input type="checkbox" className="mt-1" aria-label={`${s.code} ${s.name}`} checked={on} disabled={!s.enabled} onChange={(e) => onToggle(e.target.checked)} />
        <span className="min-w-0 flex-1">
          <span className={cx("font-medium", !s.enabled && "text-muted")}>{s.name}</span>
          <span className="ml-1.5 text-[12px] text-muted">{s.code}</span>
          {s.repeats ? (
            <span className="ml-2">
              <Pill tone="blue">{s.repeats === "yearly" ? "Every year" : "Every VAT period"}</Pill>
            </span>
          ) : null}
          {!s.enabled ? <span className="block text-[12px] text-muted">{s.onHoldReason ?? "On hold."}</span> : null}
        </span>
      </label>

      {on ? (
        <div className="mt-2.5 ml-6 space-y-3">
          {showDetails && s.repeats ? (
            problem ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-yellow-line bg-yellow-bg px-3 py-2 text-[12.5px]">
                <span>{problem}</span>
                <Button type="button" variant="secondary" onClick={onGoToTax}>
                  Open the Tax tab
                </Button>
              </div>
            ) : last ? (
              <label className="flex items-start gap-2 text-[13px]">
                <input type="checkbox" className="mt-0.5" checked={last.included} onChange={(e) => onChange({ includeLast: e.target.checked })} />
                <span>
                  Create the {last.label} return now
                  <span className="block text-[12px] text-muted">
                    {last.incorporatedAfter
                      ? `The company was incorporated on ${formatDate(last.incorporatedAfter)}, after this period ended, so it has no return for it. Tick only if that's wrong.`
                      : last.deadline === null
                      ? "There is no deadline rule for this period."
                      : last.stillDue
                        ? `The period has ended; its return is due ${nice(last.deadline)}. Untick if the client didn't exist yet or it is already filed.`
                        : `Its deadline, ${nice(last.deadline)}, has passed. Tick only if it still has to be filed.`}
                  </span>
                </span>
              </label>
            ) : null
          ) : null}

          {showDetails && !s.repeats ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {needsEventDate(s) ? (
                <Field label={s.eventLabel ?? "Date of the event"} htmlFor={`plan_event_${s.id}`} hint="The legal deadline counts from the day after.">
                  <Input
                    id={`plan_event_${s.id}`}
                    type="date"
                    value={choice.eventDate}
                    onChange={(e) => onChange({ eventDate: e.target.value })}
                    data-needs-answer=""
                    data-empty={choice.eventDate ? "false" : "true"}
                  />
                </Field>
              ) : null}
              <Field label="Legal deadline by hand (optional)" htmlFor={`plan_manual_${s.id}`} hint="Only if the rule doesn't apply or there is none.">
                <Input id={`plan_manual_${s.id}`} type="date" value={choice.manualDeadline} onChange={(e) => onChange({ manualDeadline: e.target.value })} />
              </Field>
            </div>
          ) : null}

          {s.checklist.length ? (
            <details className="text-[12.5px]">
              <summary className="cursor-pointer text-muted hover:text-ink">
                What the client must give us ({required} required{s.checklist.length > required ? `, ${s.checklist.length - required} optional` : ""})
              </summary>
              <ul className="mt-1.5 list-disc space-y-0.5 pl-5">
                {s.checklist.map((i) => (
                  <li key={`${i.kind}-${i.label}`}>
                    {i.label}
                    {i.kind === "information" ? <span className="text-muted"> (information)</span> : null}
                    {!i.required ? <span className="text-muted"> (optional)</span> : null}
                  </li>
                ))}
              </ul>
            </details>
          ) : (
            <p className="text-[12px] text-muted">No document checklist for this service yet.</p>
          )}
        </div>
      ) : null}
    </li>
  );
}

function PlanRowItem({ r }: { r: PlanRow }) {
  return (
    <li className={cx("px-4 py-3 text-[13px]", r.needsAnswer && "bg-yellow-bg")}>
      <div className="flex items-start gap-2">
        <TaxDot tax={r.tax} className="mt-1.5" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-medium">{r.title}</span>
            <Pill tone={r.kind === "repeat" ? "blue" : "green"}>{r.kind === "repeat" ? "Repeats" : "Task now"}</Pill>
          </div>
          {r.deadline ? (
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <span>
                Legal deadline <span className="font-semibold">{nice(r.deadline)}</span>
                {r.deadline.source === "manual" ? <span className="text-muted"> (by hand)</span> : null}
              </span>
              {r.deadline.passed ? <Pill tone="red">Deadline passed</Pill> : null}
              {r.deadline.source === "rule" && !r.deadline.confirmed ? <UnconfirmedTag /> : null}
              {r.deadline.nonWorkingDay ? <Pill tone="amber">Falls on a non-working day</Pill> : null}
              {r.penalty ? <Pill tone="red">{r.penalty}</Pill> : null}
            </div>
          ) : null}
          <p className="mt-0.5 text-[12px] text-muted">{r.note}</p>
        </div>
      </div>
    </li>
  );
}

function ProposalNote({ count, problems }: { count: number; problems: string[] }) {
  return (
    <div className="space-y-3 px-4 py-4 text-[13px]">
      <p>
        After saving, the proposal builder opens with {count === 1 ? "this service" : `these ${count} services`} ticked. You add the fees and the payment term there.
      </p>
      <p className="text-muted">When the client accepts, the app creates the tasks and the repeating returns, emails the client the document checklist, and makes the invoice records for the payment term.</p>
      {problems.length ? (
        <div className="rounded-[10px] border border-yellow-line bg-yellow-bg px-3 py-2 text-[12.5px]">
          Before the proposal can be accepted: {problems.join(" ")}
        </div>
      ) : null}
    </div>
  );
}

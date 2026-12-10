"use client";

import Link from "next/link";
import { useActionState, useEffect, useState, useTransition } from "react";
import { createTaskAction, previewDeadlineAction, type TaskActionState } from "@/app/(app)/tasks/actions";
import { Button, Pill, UnconfirmedTag } from "@/components/ui/basics";
import { Field, FormMessage, Input, Select } from "@/components/ui/form";
import { formatDate, isIsoDate } from "@/lib/tax-rules/dates";

interface Option {
  value: string;
  label: string;
}

type Preview = Awaited<ReturnType<typeof previewDeadlineAction>>;

// the app's own date format ("30 Sep 2026"), the same as everywhere else
const nice = (iso: string) => (isIsoDate(iso) ? formatDate(iso) : iso);

export function NewTaskForm({
  clients,
  services,
  staff,
  canAssign,
  defaultClient,
  defaultTax,
  fixedClient,
}: {
  clients: Option[];
  services: (Option & { tax: string })[];
  staff: Option[];
  canAssign: boolean;
  defaultClient?: string;
  defaultTax?: string;
  /** opened from this client's page: the client can't be changed; ownServices = the list holds only their services */
  fixedClient?: (Option & { ownServices: boolean }) | undefined;
}) {
  const [state, action, pending] = useActionState<TaskActionState, FormData>(createTaskAction, {});
  // a client with one service: it is the one
  const [serviceId, setServiceId] = useState(fixedClient?.ownServices && services.length === 1 ? (services[0]?.value ?? "") : "");
  const [periodEnd, setPeriodEnd] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [preview, setPreview] = useState<Preview>(null);
  const [, start] = useTransition();
  const shown = defaultTax ? services.filter((s) => s.tax === defaultTax) : services;

  useEffect(() => {
    if (!serviceId) return;
    start(async () => setPreview(await previewDeadlineAction({ serviceId, periodEnd: periodEnd || undefined, eventDate: eventDate || undefined })));
  }, [serviceId, periodEnd, eventDate]);

  const err = (k: string) => state.fieldErrors?.[k];
  const r = serviceId ? preview?.result : undefined;

  return (
    <form action={action} className="grid gap-4 sm:grid-cols-2" noValidate>
      {state.error ? <div className="sm:col-span-2"><FormMessage tone="error">{state.error}</FormMessage></div> : null}
      <Field label="Client" htmlFor="client_id" error={err("client_id")}>
        {fixedClient ? (
          <>
            <input type="hidden" name="client_id" value={fixedClient.value} />
            <Input id="client_id" value={fixedClient.label} readOnly className="bg-canvas" />
          </>
        ) : (
          <Select id="client_id" name="client_id" defaultValue={defaultClient ?? ""} required>
            <option value="">Choose a client</option>
            {clients.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </Select>
        )}
      </Field>
      <Field
        label="Service"
        htmlFor="service_id"
        error={err("service_id")}
        hint={
          fixedClient?.ownServices ? (
            <>
              Only this client&apos;s services are listed. Starting a new one? <Link className="underline" href={`/tasks/new?client=${fixedClient.value}`}>Show all services</Link>
            </>
          ) : fixedClient ? (
            "This client has no services yet, so all of them are listed. Pillar Two is on hold."
          ) : (
            "Pillar Two services are on hold and can't be chosen."
          )
        }
      >
        <Select id="service_id" name="service_id" value={serviceId} onChange={(e) => { setServiceId(e.target.value); setPreview(null); }} required>
          <option value="">Choose a service</option>
          {shown.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </Select>
      </Field>

      {serviceId && preview?.periodBased ? (
        <Field label="End of the tax period" htmlFor="period_end" hint="e.g. 2025-12-31 for FY 2025, or the last day of the VAT quarter." error={err("period_end")}>
          <Input id="period_end" name="period_end" type="date" value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} />
        </Field>
      ) : null}
      {serviceId && preview && !preview.periodBased && preview.eventLabel ? (
        <Field label={preview.eventLabel} htmlFor="event_date" hint="The deadline counts from the day after this date." error={err("event_date")}>
          <Input id="event_date" name="event_date" type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} />
        </Field>
      ) : null}

      {serviceId && r ? (
        <div className="rounded-[10px] border border-line bg-canvas p-4 sm:col-span-2" aria-live="polite">
          <p className="text-[12px] text-muted">Legal deadline</p>
          {r.kind === "date" ? (
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <span className="text-[16px] font-semibold">{nice(r.date)}</span>
              {!r.confirmedByTaxTeam ? <UnconfirmedTag /> : null}
              {r.fallsOnNonWorkingDay ? <Pill tone="amber">Falls on a non-working day</Pill> : null}
              {preview?.penalty ? <Pill tone="red">{preview.penalty}</Pill> : null}
            </div>
          ) : (
            <p className="mt-1 text-[14px]">Enter deadline manually. <span className="text-muted">{r.reason}</span></p>
          )}
          {preview?.description ? <p className="mt-1 text-[12px] text-muted">{preview.description}</p> : null}
        </div>
      ) : null}

      <Field label="Legal deadline (override)" htmlFor="manual_deadline" hint="Only if the rule doesn't apply or there is none. It will show as entered by hand." error={err("manual_deadline")}>
        <Input id="manual_deadline" name="manual_deadline" type="date" />
      </Field>
      <Field label="FTA reference (if any)" htmlFor="fta_reference">
        <Input id="fta_reference" name="fta_reference" />
      </Field>
      {canAssign ? (
        <Field label="Assignee" htmlFor="assignee_id">
          <Select id="assignee_id" name="assignee_id" defaultValue="">
            <option value="">Me</option>
            {staff.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </Select>
        </Field>
      ) : null}
      <Field label="Reviewer" htmlFor="reviewer_id" hint="Signs the work off before it can be filed.">
        <Select id="reviewer_id" name="reviewer_id" defaultValue="">
          <option value="">None</option>
          {staff.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </Select>
      </Field>
      <div className="sm:col-span-2">
        <Field label="Notes" htmlFor="notes">
          <textarea id="notes" name="notes" rows={3} className="w-full rounded-[10px] border border-line-strong bg-card p-3 text-[14px] focus:border-ink focus:outline-none" />
        </Field>
      </div>
      <div className="sm:col-span-2">
        <Button type="submit" disabled={pending}>{pending ? "Creating…" : "Create task"}</Button>
      </div>
    </form>
  );
}

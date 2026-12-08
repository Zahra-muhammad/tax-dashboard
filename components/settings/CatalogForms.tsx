"use client";

import { useActionState } from "react";
import {
  addHolidaysAction,
  addServiceChecklistItemAction,
  updateDeadlineRuleAction,
  updateServiceAction,
  updateTrackerAction,
  type CatalogState,
} from "@/app/(app)/settings/catalog-actions";
import { Button } from "@/components/ui/basics";
import { Field, FormMessage, Input, Select } from "@/components/ui/form";

const TEXTAREA = "w-full rounded-[10px] border border-line-strong bg-card p-3 text-[13px] focus:border-ink focus:outline-none";

function Result({ state }: { state: CatalogState }) {
  if (state.error) return <FormMessage tone="error">{state.error}</FormMessage>;
  if (state.ok && state.message) return <FormMessage tone="success">{state.message}</FormMessage>;
  return null;
}

export function ServiceForm({
  s,
}: {
  s: { id: string; default_fee: string; scope_text: string | null; assumptions_text: string | null; exclusions_text: string | null; enabled: boolean };
}) {
  const [state, action, pending] = useActionState<CatalogState, FormData>(updateServiceAction, {});
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="id" value={s.id} />
      <div className="sm:col-span-2"><Result state={state} /></div>
      <Field label="Default fee (AED, before VAT)" htmlFor={`fee-${s.id}`}>
        <Input id={`fee-${s.id}`} name="default_fee" defaultValue={s.default_fee} placeholder="Not set" />
      </Field>
      <Field label="Available" htmlFor={`en-${s.id}`}>
        <Select id={`en-${s.id}`} name="enabled" defaultValue={s.enabled ? "true" : "false"}>
          <option value="true">Yes: tasks and proposals can use it</option>
          <option value="false">No: switched off / on hold</option>
        </Select>
      </Field>
      <div className="sm:col-span-2"><Field label="Scope of work (proposal wording)" htmlFor={`sc-${s.id}`}><textarea id={`sc-${s.id}`} name="scope_text" rows={7}defaultValue={s.scope_text ?? ""} className={TEXTAREA} /></Field></div>
      <Field label="Assumptions" htmlFor={`as-${s.id}`}><textarea id={`as-${s.id}`} name="assumptions_text" rows={3} defaultValue={s.assumptions_text ?? ""} className={TEXTAREA} /></Field>
      <Field label="Exclusions" htmlFor={`ex-${s.id}`}><textarea id={`ex-${s.id}`} name="exclusions_text" rows={3} defaultValue={s.exclusions_text ?? ""} className={TEXTAREA} /></Field>
      <div className="sm:col-span-2"><Button type="submit" variant="secondary" disabled={pending}>{pending ? "Saving…" : "Save service"}</Button></div>
    </form>
  );
}

export function AddChecklistItemForm({ serviceId }: { serviceId: string }) {
  const [state, action, pending] = useActionState<CatalogState, FormData>(addServiceChecklistItemAction, {});
  return (
    <form action={action} className="flex flex-wrap items-start gap-2">
      <input type="hidden" name="service_id" value={serviceId} />
      <Input name="label" placeholder="New checklist item" aria-label="New checklist item" className="h-9 max-w-sm" />
      <Select name="kind" className="h-9 w-36" aria-label="Kind"><option value="document">Document</option><option value="information">Information</option></Select>
      <Select name="required" className="h-9 w-36" aria-label="Required"><option value="true">Required</option><option value="false">If applicable</option></Select>
      <Button type="submit" variant="secondary" disabled={pending}>Add</Button>
      {state.error ? <span className="w-full text-[12px] text-red-fg">{state.error}</span> : null}
    </form>
  );
}

export function DeadlineRuleForm({
  r,
  ruleKeys,
}: {
  r: { id: string; rule_type: string; tax_rule_key: string | null; event_label: string | null; description: string };
  ruleKeys: string[];
}) {
  const [state, action, pending] = useActionState<CatalogState, FormData>(updateDeadlineRuleAction, {});
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="id" value={r.id} />
      <div className="sm:col-span-2"><Result state={state} /></div>
      <Field label="How it is counted" htmlFor={`rt-${r.id}`}>
        <Select id={`rt-${r.id}`} name="rule_type" defaultValue={r.rule_type}>
          <option value="months_after_year_end">Months after the year / period end</option>
          <option value="days_after_period_end">Days after the period end</option>
          <option value="days_after_event">Days after an event</option>
          <option value="business_days_after_event">Business days after an event</option>
          <option value="months_after_event">Months (or years) after an event</option>
          <option value="fixed_date">A fixed date</option>
          <option value="manual">No rule: entered by hand</option>
        </Select>
      </Field>
      <Field label="Tax rule that gives the number" htmlFor={`rk-${r.id}`}>
        <Select id={`rk-${r.id}`} name="tax_rule_key" defaultValue={r.tax_rule_key ?? ""}>
          <option value="">None</option>
          {ruleKeys.map((k) => <option key={k} value={k}>{k}</option>)}
        </Select>
      </Field>
      <Field label="Event name (for event-based rules)" htmlFor={`el-${r.id}`}><Input id={`el-${r.id}`} name="event_label" defaultValue={r.event_label ?? ""} /></Field>
      <Field label="Description" htmlFor={`de-${r.id}`}><Input id={`de-${r.id}`} name="description" defaultValue={r.description} /></Field>
      <div className="sm:col-span-2"><Button type="submit" variant="secondary" disabled={pending}>Save deadline rule</Button></div>
    </form>
  );
}

export function TrackerForm({ t }: { t: { id: string; expected_days: number | null; warn_day: number | null; escalate_day: number | null; follow_up_every_days: number | null } }) {
  const [state, action, pending] = useActionState<CatalogState, FormData>(updateTrackerAction, {});
  const v = (n: number | null) => (n === null ? "" : String(n));
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-5 sm:items-end">
      <input type="hidden" name="id" value={t.id} />
      <Field label="Expected days" htmlFor={`e-${t.id}`}><Input id={`e-${t.id}`} name="expected_days" inputMode="numeric" defaultValue={v(t.expected_days)} /></Field>
      <Field label="Warn on day" htmlFor={`w-${t.id}`}><Input id={`w-${t.id}`} name="warn_day" inputMode="numeric" defaultValue={v(t.warn_day)} /></Field>
      <Field label="Escalate on day" htmlFor={`x-${t.id}`}><Input id={`x-${t.id}`} name="escalate_day" inputMode="numeric" defaultValue={v(t.escalate_day)} /></Field>
      <Field label="Follow up every (days)" htmlFor={`f-${t.id}`}><Input id={`f-${t.id}`} name="follow_up_every_days" inputMode="numeric" defaultValue={v(t.follow_up_every_days)} /></Field>
      <Button type="submit" variant="secondary" disabled={pending}>Save</Button>
      <div className="sm:col-span-5"><Result state={state} /></div>
    </form>
  );
}

export function HolidaysForm() {
  const [state, action, pending] = useActionState<CatalogState, FormData>(addHolidaysAction, {});
  return (
    <form action={action} className="space-y-3">
      <Result state={state} />
      <Field label="Add holidays: one per line" htmlFor="lines" hint="e.g. 2027-01-01 New Year's Day. Paste the official UAE list once it is announced.">
        <textarea id="lines" name="lines" rows={6} className={TEXTAREA} placeholder={"2027-01-01 New Year's Day"} />
      </Field>
      <Button type="submit" variant="secondary" disabled={pending}>{pending ? "Adding…" : "Add holidays"}</Button>
    </form>
  );
}

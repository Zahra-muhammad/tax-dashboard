"use client";

import { useActionState } from "react";
import { saveDocumentDetailsAction, type ProposalState } from "@/app/(app)/proposals/actions";
import { Button } from "@/components/ui/basics";
import { Field, FormMessage, Input, Select } from "@/components/ui/form";
import { markAnswered, need } from "@/components/ui/needs-answer";
import { fmtDate } from "@/lib/format";
import type { ProposalTimeline } from "@/lib/proposals/document/data";

/** The values shown in the boxes: what is saved, else the ready-made value ("" = nothing yet). */
export interface DocumentDetailsValues {
  letter_date: string;
  letter_ref: string;
  licence_authority: string;
  licence_no: string;
  business_activities: string;
  tax_year: string;
  payment_terms_text: string;
  signatory_name: string;
  signatory_title: string;
  timeline: ProposalTimeline;
}

const TEXTAREA = "w-full rounded-[9px] border border-line-strong bg-card p-3 text-[13.5px] focus:border-ink focus:outline-none";
const COLUMN_NAMES = ["Column 1", "Column 2", "Column 3"] as const;

/**
 * The approved CT filing design's details (proposal-template/DESIGN.md, "Variable fields").
 * Every box starts with what the download would print today; a yellow box still needs an
 * answer. Saved as shown. Read-only once the proposal is sent.
 */
export function DocumentDetailsForm({ id, values, ctFiling }: { id: string; values: DocumentDetailsValues; ctFiling: boolean }) {
  const [state, action, pending] = useActionState<ProposalState, FormData>(saveDocumentDetailsAction, {});
  const t = values.timeline;
  return (
    <form action={action} onInput={markAnswered} onChange={markAnswered} className="space-y-4">
      <input type="hidden" name="id" value={id} />
      {state.error ? <FormMessage tone="error">{state.error}</FormMessage> : null}
      {state.ok ? <FormMessage tone="success">{state.message}</FormMessage> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Letter date" htmlFor="doc-date">
          <Input id="doc-date" name="letter_date" type="date" defaultValue={values.letter_date} {...need(values.letter_date)} />
        </Field>
        <Field label="Reference no" htmlFor="doc-ref" hint="Printed on the letter and the cover.">
          <Input id="doc-ref" name="letter_ref" maxLength={60} defaultValue={values.letter_ref} {...need(values.letter_ref)} />
        </Field>
        <Field label="Licence authority" htmlFor="doc-authority" hint="Who issued the trade licence.">
          <Input id="doc-authority" name="licence_authority" maxLength={200} defaultValue={values.licence_authority} {...need(values.licence_authority)} />
        </Field>
        <Field label="Licence number" htmlFor="doc-licence">
          <Input id="doc-licence" name="licence_no" maxLength={100} defaultValue={values.licence_no} {...need(values.licence_no)} />
        </Field>
        {/* the tax year and the timeline are printed in the CT filing pages only */}
        {ctFiling ? (
          <Field label="Tax year" htmlFor="doc-year">
            <Input id="doc-year" name="tax_year" inputMode="numeric" maxLength={4} defaultValue={values.tax_year} {...need(values.tax_year)} />
          </Field>
        ) : null}
        <Field label="Payment terms" htmlFor="doc-terms" hint="As printed under the fees.">
          <Input id="doc-terms" name="payment_terms_text" maxLength={100} defaultValue={values.payment_terms_text} {...need(values.payment_terms_text)} />
        </Field>
      </div>
      <Field label="Business activities" htmlFor="doc-activities" hint="As on the trade licence. The letter adds the full stop.">
        <textarea id="doc-activities" name="business_activities" rows={3} maxLength={1000} defaultValue={values.business_activities} className={TEXTAREA} {...need(values.business_activities)} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Signed by" htmlFor="doc-signatory">
          <Input id="doc-signatory" name="signatory_name" maxLength={120} defaultValue={values.signatory_name} {...need(values.signatory_name)} />
        </Field>
        <Field label="Their title" htmlFor="doc-signatory-title">
          <Input id="doc-signatory-title" name="signatory_title" maxLength={120} defaultValue={values.signatory_title} {...need(values.signatory_title)} />
        </Field>
      </div>

      {ctFiling ? (
      <fieldset className="space-y-3 rounded-[10px] border border-line p-4">
        <legend className="px-1 text-[12.5px] font-medium">Project timeline</legend>
        <Field label="Days to finish" htmlFor="doc-days" hint="The days in the timeline's sentence.">
          <Input id="doc-days" name="timeline_days" maxLength={20} defaultValue={t.days} className="sm:max-w-[160px]" {...need(t.days)} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-3">
          {t.columns.map((c, i) => (
            <Field key={COLUMN_NAMES[i]} label={`${COLUMN_NAMES[i]} heading (days)`} htmlFor={`doc-col-${i}`}>
              <Input id={`doc-col-${i}`} name={`timeline_col_${i}`} maxLength={20} defaultValue={c} {...need(c)} />
            </Field>
          ))}
        </div>
        <div className="space-y-3">
          {t.rows.map((r, i) => (
            <div key={i} className="grid gap-3 sm:grid-cols-[1fr_130px_130px]">
              <Field label={`Step ${i + 1}`} htmlFor={`doc-row-${i}`}>
                <Input id={`doc-row-${i}`} name={`timeline_row_${i}_label`} maxLength={60} defaultValue={r.label} {...need(r.label)} />
              </Field>
              <Field label="Starts in" htmlFor={`doc-row-${i}-start`}>
                <Select id={`doc-row-${i}-start`} name={`timeline_row_${i}_start`} defaultValue={String(r.start)}>
                  {COLUMN_NAMES.map((name, c) => <option key={name} value={c}>{name}</option>)}
                </Select>
              </Field>
              <Field label="Covers" htmlFor={`doc-row-${i}-span`}>
                <Select id={`doc-row-${i}-span`} name={`timeline_row_${i}_span`} defaultValue={String(r.span)}>
                  <option value="1">1 column</option>
                  <option value="2">2 columns</option>
                  <option value="3">3 columns</option>
                </Select>
              </Field>
            </div>
          ))}
        </div>
      </fieldset>
      ) : null}

      <Button type="submit" variant="secondary" disabled={pending}>{pending ? "Saving…" : "Save document details"}</Button>
    </form>
  );
}

/** Once sent: what the client received. */
export function DocumentDetailsView({ values, ctFiling }: { values: DocumentDetailsValues; ctFiling: boolean }) {
  const t = values.timeline;
  const rows: [string, string][] = [
    ["Letter date", values.letter_date ? fmtDate(values.letter_date) : ""],
    ["Reference no", values.letter_ref],
    ["Licence authority", values.licence_authority],
    ["Licence number", values.licence_no],
    ...(ctFiling ? ([["Tax year", values.tax_year]] as [string, string][]) : []),
    ["Payment terms", values.payment_terms_text],
    ["Business activities", values.business_activities],
    ["Signed by", [values.signatory_name, values.signatory_title].filter(Boolean).join(", ")],
    ...(ctFiling ? ([["Timeline", `${t.days} days: ${t.rows.map((r) => r.label).join(", ")}`]] as [string, string][]) : []),
  ];
  return (
    <dl className="grid gap-x-4 gap-y-2 text-[13px] sm:grid-cols-[150px_1fr]">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted">{k}</dt>
          <dd className="break-words">{v || "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

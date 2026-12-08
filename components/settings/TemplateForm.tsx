"use client";

import { useActionState, useMemo, useState } from "react";
import { updateTemplateAction, type TemplateState } from "@/app/(app)/settings/template-actions";
import { Button } from "@/components/ui/basics";
import { Field, FormMessage, Input } from "@/components/ui/form";
import { listHtml, renderEmail } from "@/lib/email/render";

const SAMPLE = {
  client_name: "Al Noor Trading LLC",
  contact_name: "Ahmed",
  company_name: "FinApt Group",
  service_name: "VAT Return Preparation & Filing",
  period_label: "Jul–Sep 2026",
  deadline: "28 Oct 2026",
  checklist_html: listHtml(["Sales invoices", "Purchase invoices", "Bank statements"]),
  invoice_no: "FA-INV-2026-0001",
  amount: "AED 5,250",
  due_date: "21 Dec 2026",
  ref_no: "FA-TAX-2026-0142",
  valid_until: "21 Dec 2026",
  fta_reference: "FTA-123",
  item: "trade licence",
  expiry_date: "31 Dec 2026",
};

export function TemplateForm({ t }: { t: { id: string; subject: string; body_html: string; placeholders: string[] } }) {
  const [state, action, pending] = useActionState<TemplateState, FormData>(updateTemplateAction, {});
  const [subject, setSubject] = useState(t.subject);
  const [body, setBody] = useState(t.body_html);
  const preview = useMemo(() => renderEmail({ subject, body_html: body }, SAMPLE, { name: "FinApt Group" }), [subject, body]);
  return (
    <form action={action} className="grid gap-4 lg:grid-cols-2">
      <input type="hidden" name="id" value={t.id} />
      <div className="space-y-3">
        {state.error ? <FormMessage tone="error">{state.error}</FormMessage> : null}
        {state.ok ? <FormMessage tone="success">Saved.</FormMessage> : null}
        <Field label="Subject" htmlFor={`s-${t.id}`}>
          <Input id={`s-${t.id}`} name="subject" value={subject} onChange={(e) => setSubject(e.target.value)} />
        </Field>
        <Field label="Body (simple HTML)" htmlFor={`b-${t.id}`} hint={`Placeholders: ${t.placeholders.map((p) => `{{${p}}}`).join(", ")}`}>
          <textarea id={`b-${t.id}`} name="body_html" rows={10} value={body} onChange={(e) => setBody(e.target.value)} className="w-full rounded-[10px] border border-line-strong bg-card p-3 font-mono text-[12px] focus:border-ink focus:outline-none" />
        </Field>
        <Button type="submit" variant="secondary" disabled={pending}>{pending ? "Saving…" : "Save template"}</Button>
      </div>
      <div>
        <p className="mb-2 text-[12px] text-muted">Preview with sample values: {preview.subject}</p>
        {/* sandboxed: the preview can't run scripts or reach the page */}
        <iframe title="Email preview" sandbox="" srcDoc={preview.html} className="h-96 w-full rounded-[10px] border border-line bg-white" />
      </div>
    </form>
  );
}

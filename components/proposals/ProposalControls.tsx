"use client";

import { useRouter } from "next/navigation";
import { useActionState, useState, useTransition } from "react";
import {
  approveProposalAction,
  recordDecisionAction,
  renewProposalAction,
  saveWordingAction,
  sendForApprovalAction,
  sendToClientAction,
  type ProposalState,
} from "@/app/(app)/proposals/actions";
import { Button, ButtonLink, buttonClass } from "@/components/ui/basics";
import { Field, FormMessage } from "@/components/ui/form";
import type { Wording } from "@/lib/proposals/wording";

export function ProposalButtons({
  id,
  status,
  needsApproval,
  approved,
  isHead,
  design = null,
}: {
  id: string;
  status: string;
  needsApproval: boolean;
  approved: boolean;
  isHead: boolean;
  /** A CT return filing proposal in the approved design: ready = every document detail is filled in. */
  design?: { ready: boolean } | null;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<ProposalState | null>(null);
  const run = (fn: () => Promise<ProposalState>, confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    start(async () => {
      setMsg(await fn());
      router.refresh();
    });
  };
  const editable = status === "draft" || status === "pending_approval";
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {design ? (
          design.ready ? (
            <>
              <a href={`/api/proposals/${id}/pdf`} download className={buttonClass("secondary")}>Download PDF</a>
              <a href={`/api/proposals/${id}/pptx`} download className={buttonClass("secondary")}>Download PowerPoint</a>
            </>
          ) : (
            <>
              <Button type="button" variant="secondary" disabled title="Fill in the document details first.">Download PDF</Button>
              <Button type="button" variant="secondary" disabled title="Fill in the document details first.">Download PowerPoint</Button>
            </>
          )
        ) : (
          <a href={`/api/proposals/${id}/summary-pdf`} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center rounded-[10px] border border-line-strong bg-card px-3.5 text-[13px] font-medium hover:bg-hover">
            Preview PDF
          </a>
        )}
        {editable ? <ButtonLink href={`/proposals/${id}/edit`}>Edit services and fees</ButtonLink> : null}
        {status === "draft" && needsApproval && !approved ? (
          <Button type="button" disabled={pending} onClick={() => run(() => sendForApprovalAction(id))}>Send for approval</Button>
        ) : null}
        {status === "draft" && (!needsApproval || approved) ? (
          <Button type="button" disabled={pending} onClick={() => run(() => sendToClientAction(id), "Send this proposal to the client?")}>Send to client</Button>
        ) : null}
        {status === "pending_approval" && isHead ? (
          <Button type="button" disabled={pending} onClick={() => run(() => approveProposalAction(id))}>Approve</Button>
        ) : null}
        {status === "sent" ? (
          <>
            <Button type="button" disabled={pending} onClick={() => run(() => recordDecisionAction(id, "accepted"), "Record that the client ACCEPTED? This sets up the tasks, repeats and invoices.")}>Client accepted</Button>
            <Button type="button" variant="danger" disabled={pending} onClick={() => run(() => recordDecisionAction(id, "rejected"), "Record that the client rejected it?")}>Client rejected</Button>
          </>
        ) : null}
        {["accepted", "rejected", "expired"].includes(status) ? (
          <Button type="button" variant="secondary" disabled={pending} onClick={() => run(() => renewProposalAction(id))}>Renew for next year</Button>
        ) : null}
      </div>
      {design && !design.ready ? <p className="text-[13px] text-muted">Fill in the document details below to download the PDF and the PowerPoint.</p> : null}
      {msg?.error ? <FormMessage tone="error">{msg.error}</FormMessage> : null}
      {msg?.ok && msg.message ? <FormMessage tone="success">{msg.message}</FormMessage> : null}
    </div>
  );
}

const TEXTAREA = "w-full rounded-[10px] border border-line-strong bg-card p-3 text-[13px] focus:border-ink focus:outline-none";

/** documentOnly: the approved design prints only the scope and the assumptions (its letter and terms are fixed). */
export function WordingForm({ id, wording, services, documentOnly = false }: { id: string; wording: Wording; services: { code: string; name: string }[]; documentOnly?: boolean }) {
  const [state, action, pending] = useActionState<ProposalState, FormData>(saveWordingAction, {});
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="id" value={id} />
      {state.error ? <FormMessage tone="error">{state.error}</FormMessage> : null}
      {state.ok ? <FormMessage tone="success">{state.message}</FormMessage> : null}
      {documentOnly ? null : <Field label="Opening" htmlFor="w-intro"><textarea id="w-intro" name="intro" rows={3} defaultValue={wording.intro} className={TEXTAREA} /></Field>}
      {services.map((s) => (
        <Field key={s.code} label={`Scope: ${s.name}`} htmlFor={`w-${s.code}`} hint={documentOnly ? "One step a line: each line is a bullet point." : undefined}>
          <textarea id={`w-${s.code}`} name={`scope:${s.code}`} rows={documentOnly ? 6 : 3} defaultValue={wording.scope[s.code] ?? ""} className={TEXTAREA} />
        </Field>
      ))}
      <Field label="Assumptions" htmlFor="w-ass"><textarea id="w-ass" name="assumptions" rows={3} defaultValue={wording.assumptions} className={TEXTAREA} /></Field>
      <Field label="Exclusions" htmlFor="w-exc"><textarea id="w-exc" name="exclusions" rows={3} defaultValue={wording.exclusions} className={TEXTAREA} /></Field>
      {documentOnly ? null : (
        <>
          <Field label="Payment terms" htmlFor="w-pay"><textarea id="w-pay" name="payment_terms" rows={2} defaultValue={wording.payment_terms} className={TEXTAREA} /></Field>
          <Field label="Closing" htmlFor="w-close"><textarea id="w-close" name="closing" rows={2} defaultValue={wording.closing} className={TEXTAREA} /></Field>
        </>
      )}
      <Button type="submit" variant="secondary" disabled={pending}>{pending ? "Saving…" : "Save wording"}</Button>
    </form>
  );
}

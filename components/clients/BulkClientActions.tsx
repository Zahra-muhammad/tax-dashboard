"use client";

import { useActionState } from "react";
import { bulkEmailAction, type BulkState } from "@/app/(app)/clients/bulk-actions";
import { Button } from "@/components/ui/basics";
import { FormMessage, Select } from "@/components/ui/form";
import { DeleteClients } from "./DeleteClients";

/**
 * The ticked rows in the table belong to this form (form="bulk-form").
 * `readOnly` (preview mode) shows the bar but never sends anything.
 */
export function BulkClientActions({ readOnly = false, canDelete = false }: { readOnly?: boolean; canDelete?: boolean }) {
  const [state, action, pending] = useActionState<BulkState, FormData>(bulkEmailAction, {});
  return (
    <div className="border-b border-line px-5 py-3">
      <form id="bulk-form" action={readOnly ? undefined : action} onSubmit={readOnly ? (e) => e.preventDefault() : undefined} className="flex flex-wrap items-center gap-2">
        <span className="text-[13px] text-muted">For the ticked clients:</span>
        <Select name="template" aria-label="Bulk email" className="h-9 w-auto min-w-64">
          <option value="vat_data_request">Email the VAT data request for their latest period</option>
          <option value="ct_data_request">Email the Corporate Tax data request for their last year</option>
        </Select>
        <Button type="submit" variant="secondary" disabled={pending || readOnly} title={readOnly ? "Read-only" : undefined}>
          {pending ? "Preparing…" : "Send"}
        </Button>
      </form>
      {/* outside the email form: Enter in its confirm box must never send the emails */}
      {canDelete && !readOnly ? (
        <div className="mt-2 flex items-center gap-2 border-t border-line pt-2">
          <span className="text-[13px] text-muted">Added by mistake?</span>
          <DeleteClients label="Delete the ticked clients" />
        </div>
      ) : null}
      {state.error ? (
        <div className="mt-2">
          <FormMessage tone="error">{state.error}</FormMessage>
        </div>
      ) : null}
      {state.done ? (
        <div className="mt-2 space-y-1">
          <FormMessage tone="success">
            {state.queued} email{state.queued === 1 ? "" : "s"} prepared. {state.note}
          </FormMessage>
          {state.skipped && state.skipped.length > 0 ? (
            <details className="text-[12px] text-muted">
              <summary className="cursor-pointer">{state.skipped.length} skipped</summary>
              <ul className="mt-1 list-disc pl-5">
                {state.skipped.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            </details>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

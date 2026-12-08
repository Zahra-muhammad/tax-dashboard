"use client";

import { useActionState } from "react";
import { runJobsAction, type RunJobsState } from "@/app/(app)/settings/jobs-actions";
import { Button } from "@/components/ui/basics";
import { Field, FormMessage, Input } from "@/components/ui/form";

export function RunJobsForm() {
  const [state, action, pending] = useActionState<RunJobsState, FormData>(runJobsAction, {});
  return (
    <form action={action} className="space-y-3">
      {state.error ? <FormMessage tone="error">{state.error}</FormMessage> : null}
      {state.results ? (
        <FormMessage tone="success">
          {state.results.map((r) => `${r.job}: ${r.status}${Object.keys(r.details).length ? ` (${Object.entries(r.details).map(([k, v]) => `${k.replace(/_/g, " ")} ${v}`).join(", ")})` : ""}`).join(" · ")}
        </FormMessage>
      ) : null}
      <div className="flex flex-wrap items-end gap-2">
        <Field label="As if today were" htmlFor="run_date" hint="Leave empty for today. Use a later date to test repeating work.">
          <Input id="run_date" name="run_date" type="date" className="w-48" />
        </Field>
        <Button type="submit" variant="secondary" disabled={pending}>{pending ? "Running…" : "Run now"}</Button>
      </div>
    </form>
  );
}

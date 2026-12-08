"use client";

import { useActionState, useState } from "react";
import { createBundleAction, type BundleState } from "@/app/(app)/settings/bundle-actions";
import { Button } from "@/components/ui/basics";
import { Field, FormMessage, Input, Select } from "@/components/ui/form";

export function BundleForm({ services }: { services: { value: string; label: string }[] }) {
  const [state, action, pending] = useActionState<BundleState, FormData>(createBundleAction, {});
  const [rows, setRows] = useState(2);
  return (
    <form action={action} className="space-y-3">
      {state.error ? <FormMessage tone="error">{state.error}</FormMessage> : null}
      {state.ok ? <FormMessage tone="success">Bundle added.</FormMessage> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name" htmlFor="b-name"><Input id="b-name" name="name" placeholder="e.g. CT return + 4 VAT returns" /></Field>
        <Field label="Description" htmlFor="b-desc"><Input id="b-desc" name="description" /></Field>
      </div>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="grid grid-cols-[1fr_100px] gap-2">
          <Select name="service_id" aria-label={`Service ${i + 1}`} defaultValue="">
            <option value="">Choose a service</option>
            {services.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </Select>
          <Input name="quantity" aria-label={`Quantity ${i + 1}`} inputMode="numeric" defaultValue="1" />
        </div>
      ))}
      <div className="flex gap-2">
        <Button type="button" variant="ghost" onClick={() => setRows((r) => Math.min(10, r + 1))}>+ Another service</Button>
        <Button type="submit" variant="secondary" disabled={pending}>{pending ? "Adding…" : "Add bundle"}</Button>
      </div>
    </form>
  );
}

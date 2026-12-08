"use client";

import { useActionState } from "react";
import { createRuleVersionAction, createUserAction, updateSettingAction, type ActionState } from "@/app/(app)/settings/actions";
import { Button } from "@/components/ui/basics";
import { Field, FormMessage, Input, Select } from "@/components/ui/form";
import { ROLE_LABELS, ROLES } from "@/lib/auth/permissions";

const empty: ActionState = {};

export function SettingForm({ settingKey, kind, initial }: { settingKey: string; kind: string; initial: string }) {
  const [state, action, pending] = useActionState(updateSettingAction, empty);
  return (
    <form action={action} className="flex flex-wrap items-start gap-2">
      <input type="hidden" name="key" value={settingKey} />
      {kind === "boolean" ? (
        <Select name="value" defaultValue={initial || "false"} aria-label="Value" className="w-40">
          <option value="false">No</option>
          <option value="true">Yes</option>
        </Select>
      ) : (
        <Input name="value" defaultValue={initial} aria-label="Value" className="w-56" placeholder="Not set" />
      )}
      <Button type="submit" variant="secondary" disabled={pending}>
        {pending ? "Saving…" : "Save"}
      </Button>
      {state.error ? <p className="w-full text-[12px] text-red-fg" role="alert">{state.error}</p> : null}
      {state.ok ? <p className="w-full text-[12px] text-green-fg" role="status">{state.message}</p> : null}
    </form>
  );
}

export function NewUserForm() {
  const [state, action, pending] = useActionState(createUserAction, empty);
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-2" noValidate>
      {state.error ? (
        <div className="sm:col-span-2">
          <FormMessage tone="error">{state.error}</FormMessage>
        </div>
      ) : null}
      {state.ok ? (
        <div className="sm:col-span-2">
          <FormMessage tone="success">{state.message}</FormMessage>
        </div>
      ) : null}
      <Field label="Full name" htmlFor="full_name" error={state.fieldErrors?.full_name}>
        <Input id="full_name" name="full_name" required />
      </Field>
      <Field label="Work email" htmlFor="new_email" error={state.fieldErrors?.email}>
        <Input id="new_email" name="email" type="email" required />
      </Field>
      <Field label="Role" htmlFor="role" error={state.fieldErrors?.role}>
        <Select id="role" name="role" defaultValue="staff">
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABELS[r]}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Temporary password" htmlFor="new_password" hint="They must change it at first login." error={state.fieldErrors?.password}>
        <Input id="new_password" name="password" type="password" autoComplete="new-password" required />
      </Field>
      <div className="sm:col-span-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Creating…" : "Create account"}
        </Button>
      </div>
    </form>
  );
}

export function NewRuleVersionForm({ ruleKey, unit, hint }: { ruleKey: string; unit: string; hint: string }) {
  const [state, action, pending] = useActionState(createRuleVersionAction, empty);
  const id = ruleKey.replace(/\./g, "-");
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2" noValidate>
      <input type="hidden" name="key" value={ruleKey} />
      <input type="hidden" name="unit" value={unit} />
      {state.error ? (
        <div className="sm:col-span-2">
          <FormMessage tone="error">{state.error}</FormMessage>
        </div>
      ) : null}
      {state.ok ? (
        <div className="sm:col-span-2">
          <FormMessage tone="success">{state.message}</FormMessage>
        </div>
      ) : null}
      <Field label="New value" htmlFor={`${id}-value`} hint={hint} error={state.fieldErrors?.value}>
        <Input id={`${id}-value`} name="value" required />
      </Field>
      <Field label="Applies from" htmlFor={`${id}-from`} hint="YYYY-MM-DD" error={state.fieldErrors?.effective_from}>
        <Input id={`${id}-from`} name="effective_from" type="date" required />
      </Field>
      <Field label="Law and article" htmlFor={`${id}-ref`} error={state.fieldErrors?.legal_reference}>
        <Input id={`${id}-ref`} name="legal_reference" required />
      </Field>
      <Field label="Source link" htmlFor={`${id}-url`} error={state.fieldErrors?.source_url}>
        <Input id={`${id}-url`} name="source_url" type="url" placeholder="https://" />
      </Field>
      <div className="sm:col-span-2">
        <Button type="submit" variant="secondary" disabled={pending}>
          {pending ? "Saving…" : "Save new version"}
        </Button>
      </div>
    </form>
  );
}

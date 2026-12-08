"use client";

import { useActionState, useState, useTransition } from "react";
import { confirmMfaEnrollment, startMfaEnrollment, type EnrollState } from "@/app/(app)/account/actions";
import { Button } from "@/components/ui/basics";
import { Field, FormMessage, Input } from "@/components/ui/form";

export function MfaSetup() {
  const [enrollment, setEnrollment] = useState<EnrollState | null>(null);
  const [starting, startTransition] = useTransition();
  const [state, action, pending] = useActionState(confirmMfaEnrollment, {} as EnrollState);

  if (state.done) return <FormMessage tone="success">Two-step login is on. You’ll be asked for a code each time you log in.</FormMessage>;

  if (!enrollment?.factorId) {
    return (
      <div className="space-y-3">
        {enrollment?.error ? <FormMessage tone="error">{enrollment.error}</FormMessage> : null}
        <Button type="button" disabled={starting} onClick={() => startTransition(async () => setEnrollment(await startMfaEnrollment()))}>
          {starting ? "Starting…" : "Set up two-step login"}
        </Button>
      </div>
    );
  }

  return (
    <div className="grid gap-5 sm:grid-cols-[180px_1fr]">
      <div>
        {/* the QR code is an SVG data URL from Supabase */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={enrollment.qrCode} alt="QR code to scan with your authenticator app" className="size-44 rounded-[10px] border border-line bg-white p-2" />
      </div>
      <form action={action} className="space-y-3">
        <p className="text-[13px] text-muted">
          1. Scan the code with an authenticator app (Microsoft Authenticator, Google Authenticator, 1Password…). Can’t scan? Enter this key:{" "}
          <code className="break-all text-ink">{enrollment.secret}</code>
        </p>
        <p className="text-[13px] text-muted">2. Enter the 6-digit code the app shows.</p>
        {state.error ? <FormMessage tone="error">{state.error}</FormMessage> : null}
        <input type="hidden" name="factorId" value={enrollment.factorId} />
        <Field label="6-digit code" htmlFor="mfa-code">
          <Input id="mfa-code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} className="w-40" required />
        </Field>
        <Button type="submit" disabled={pending}>
          {pending ? "Checking…" : "Switch on"}
        </Button>
      </form>
    </div>
  );
}

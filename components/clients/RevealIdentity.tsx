"use client";

import { useState, useTransition } from "react";
import { revealIdentityAction } from "@/app/(app)/clients/actions";

/** Shows the full numbers on request. The view is written to the audit log. */
export function RevealIdentity({ clientId, maskedEid, maskedPassport }: { clientId: string; maskedEid: string | null; maskedPassport: string | null }) {
  const [shown, setShown] = useState<{ emirates_id_no: string | null; passport_no: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!maskedEid && !maskedPassport) return <span className="text-muted">Not recorded</span>;
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <span className="tabular-nums">
        EID {shown ? (shown.emirates_id_no ?? "—") : (maskedEid ?? "—")} · Passport {shown ? (shown.passport_no ?? "—") : (maskedPassport ?? "—")}
      </span>
      {shown ? (
        <button type="button" className="text-[12px] text-muted underline" onClick={() => setShown(null)}>
          Hide
        </button>
      ) : (
        <button
          type="button"
          className="text-[12px] text-muted underline hover:text-ink"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await revealIdentityAction(clientId);
              if ("error" in r) setError(r.error);
              else setShown(r);
            })
          }
        >
          {pending ? "Loading…" : "Show full numbers (logged)"}
        </button>
      )}
      {error ? <span className="text-[12px] text-red-fg">{error}</span> : null}
    </span>
  );
}

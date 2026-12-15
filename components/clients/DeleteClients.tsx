"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState, useTransition } from "react";
import { deleteClientsAction } from "@/app/(app)/clients/actions";
import { Button } from "@/components/ui/basics";
import { FormMessage, Input } from "@/components/ui/form";

/**
 * "Delete" for the Admin: a client added by mistake (or a wrong import) goes for good, with its
 * contacts, open work, drafts and uploaded documents. The database refuses a client with tax
 * records (issued invoice, payment, filed return, finished work, approved calculation, sent
 * proposal): those can only be archived. Typing DELETE is the confirmation.
 *
 * `clients` = the client on its page; without it, the clients ticked in the list ("Select").
 */
export function DeleteClients({ clients, done = "/clients?deleted=1", label }: { clients?: { id: string; name: string }[]; done?: string; label?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [chosen, setChosen] = useState<{ id: string; name: string }[]>([]);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);

  function open() {
    // the ticked rows of the client list (their checkboxes belong to the bulk form)
    const list =
      clients ??
      [...document.querySelectorAll<HTMLInputElement>('input[name="client_ids"][form="bulk-form"]:checked')].map((box) => ({
        id: box.value,
        name: (box.getAttribute("aria-label") ?? "").replace(/^Select /, ""),
      }));
    setChosen(list);
    setTyped("");
    setError(list.length === 0 ? "Tick the clients to delete first." : null);
    ref.current?.showModal();
  }

  function confirm() {
    start(async () => {
      setError(null);
      const r = await deleteClientsAction(chosen.map((c) => c.id)).catch(() => ({ error: "The connection was lost. Open the client list to see what was deleted." }));
      if ("error" in r && r.error) return setError(r.error);
      ref.current?.close();
      router.push(`${done}${done.includes("?") ? "&" : "?"}n=${chosen.length}`);
      router.refresh();
    });
  }

  const many = chosen.length !== 1;
  return (
    <>
      <Button type="button" variant="danger" className="h-8" onClick={open}>
        {label ?? (clients ? "Delete client" : "Delete…")}
      </Button>
      <dialog
        ref={ref}
        aria-labelledby={titleId}
        className="m-auto w-[min(520px,calc(100vw-24px))] rounded-[16px] border border-line bg-card p-0 text-left text-[13.5px] font-normal text-ink shadow-xl backdrop:bg-black/45"
      >
        <div className="space-y-4 p-5" data-testid="delete-clients">
          <div>
            <h2 id={titleId} className="text-[16px] font-semibold">
              {chosen.length === 0 ? "Delete clients" : many ? `Delete ${chosen.length} clients for good?` : `Delete ${chosen[0]?.name} for good?`}
            </h2>
            <p className="mt-1 text-muted">
              {many ? "Their" : "Its"} contacts, open work, drafts and uploaded documents are deleted too. This can&apos;t be undone. The History keeps a note of who deleted {many ? "them" : "it"}.
            </p>
          </div>
          {many && chosen.length > 0 ? (
            <ul className="max-h-40 list-disc overflow-y-auto rounded-[10px] bg-canvas py-2 pr-3 pl-8 text-[13px]">
              {chosen.map((c) => <li key={c.id}>{c.name}</li>)}
            </ul>
          ) : null}
          <p className="text-[12.5px] text-muted">A client with tax records (an invoice issued, a payment, a return filed, finished work, an approved calculation or a proposal sent) can&apos;t be deleted: the law says to keep them. Archive it instead.</p>
          {chosen.length > 0 ? (
            <label className="block text-[13px]">
              Type <span className="font-semibold">DELETE</span> to confirm
              <Input className="mt-1" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" aria-label="Type DELETE to confirm" />
            </label>
          ) : null}
          {error ? <FormMessage tone="error">{error}</FormMessage> : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => ref.current?.close()}>Cancel</Button>
            {chosen.length > 0 ? (
              <Button type="button" variant="danger" disabled={pending || typed.trim().toUpperCase() !== "DELETE"} onClick={confirm}>
                {pending ? "Deleting…" : many ? `Delete ${chosen.length} clients` : "Delete for good"}
              </Button>
            ) : null}
          </div>
        </div>
      </dialog>
    </>
  );
}

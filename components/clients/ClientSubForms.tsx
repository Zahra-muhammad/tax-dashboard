"use client";

import { useRouter } from "next/navigation";
import { useActionState, useCallback, useEffect, useRef, useState } from "react";
import { addCommunicationAction, addContactAction, type SimpleState } from "@/app/(app)/clients/actions";
import { uploadDocument } from "@/components/documents/upload";
import { Button } from "@/components/ui/basics";
import { Field, FormMessage, Input, Select } from "@/components/ui/form";
import { DOC_TYPES } from "@/lib/clients/schema";
import { guessChecklistItem, guessDocType } from "@/lib/documents";

export function ContactForm({ clientId }: { clientId: string }) {
  const [state, action, pending] = useActionState<SimpleState, FormData>(addContactAction, {});
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2" noValidate>
      <input type="hidden" name="client_id" value={clientId} />
      {state.error ? <div className="sm:col-span-2"><FormMessage tone="error">{state.error}</FormMessage></div> : null}
      {state.ok ? <div className="sm:col-span-2"><FormMessage tone="success">Contact added.</FormMessage></div> : null}
      <Field label="Name" htmlFor="c-name"><Input id="c-name" name="name" required /></Field>
      <Field label="Role" htmlFor="c-role"><Input id="c-role" name="role" /></Field>
      <Field label="Email" htmlFor="c-email"><Input id="c-email" name="email" type="email" /></Field>
      <Field label="Phone" htmlFor="c-phone"><Input id="c-phone" name="phone" /></Field>
      <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" name="is_primary" value="true" /> Main contact (receives emails)</label>
      <div className="sm:col-span-2"><Button type="submit" variant="secondary" disabled={pending}>{pending ? "Adding…" : "Add contact"}</Button></div>
    </form>
  );
}

export function DocumentUploadForm({
  clientId,
  taskId,
  checklist,
  defaultType,
}: {
  clientId: string;
  taskId?: string;
  checklist?: { id: string; label: string }[];
  defaultType?: (typeof DOC_TYPES)[number];
}) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) {
      setMessage({ tone: "error", text: "Choose a file to upload." });
      return;
    }
    setBusy(true);
    setMessage(null);
    const result = await uploadDocument(file, {
      clientId,
      taskId: taskId ?? null,
      docType: String(form.get("doc_type")) as (typeof DOC_TYPES)[number],
      expiryDate: String(form.get("expiry_date") ?? "") || null,
      checklistId: String(form.get("checklist_id") ?? "") || null,
    });
    setBusy(false);
    if ("error" in result) setMessage({ tone: "error", text: result.error });
    else {
      setMessage({ tone: "success", text: result.ticked.length ? `Uploaded. Ticked on the checklist: ${result.ticked.join(", ")}.` : "Uploaded." });
      formRef.current?.reset();
      router.refresh();
    }
  }

  // the file's name often says what it is: fill in the type (and the checklist line); staff can change both
  const onFile = useCallback(
    (name: string) => {
      const form = formRef.current;
      const type = form?.elements.namedItem("doc_type");
      const line = form?.elements.namedItem("checklist_id");
      const guess = guessDocType(name);
      if (guess && type instanceof HTMLSelectElement) type.value = guess;
      if (line instanceof HTMLSelectElement && line.value === "" && (guess === null || guess === "Other")) line.value = guessChecklistItem(name, checklist ?? [])?.id ?? "";
    },
    [checklist],
  );

  // a file picked while the page was still loading: nobody was listening yet, so look once now.
  // Otherwise a passport would stay "Trade License" and tick the wrong checklist item.
  const looked = useRef(false);
  useEffect(() => {
    if (looked.current) return;
    looked.current = true;
    const input = formRef.current?.elements.namedItem("file");
    const name = input instanceof HTMLInputElement ? input.files?.[0]?.name : undefined;
    if (name) onFile(name);
  }, [onFile]);

  return (
    <form ref={formRef} onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2" noValidate>
      {message ? <div className="sm:col-span-2"><FormMessage tone={message.tone}>{message.text}</FormMessage></div> : null}
      <Field label="Document type" htmlFor="doc_type" hint="The checklist is ticked by itself when this document answers one of its items.">
        <Select id="doc_type" name="doc_type" defaultValue={defaultType ?? "Trade License"}>
          {DOC_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
        </Select>
      </Field>
      <Field label="Expiry date (if it has one)" htmlFor="expiry_date">
        <Input id="expiry_date" name="expiry_date" type="date" />
      </Field>
      {checklist && checklist.length > 0 ? (
        <Field label="This answers checklist item" htmlFor="checklist_id">
          <Select id="checklist_id" name="checklist_id" defaultValue="">
            <option value="">Work it out from the document type</option>
            {checklist.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </Select>
        </Field>
      ) : null}
      <Field label="File" htmlFor="file" hint="PDF, image, Word, Excel or CSV, up to 25 MB. Stored privately.">
        <Input id="file" name="file" type="file" className="pt-1.5" required onChange={(e) => onFile(e.target.files?.[0]?.name ?? "")} />
      </Field>
      <div className="sm:col-span-2"><Button type="submit" variant="secondary" disabled={busy}>{busy ? "Uploading…" : "Upload"}</Button></div>
    </form>
  );
}

export function CommunicationForm({ clientId, taskId }: { clientId: string; taskId?: string }) {
  const [state, action, pending] = useActionState<SimpleState, FormData>(addCommunicationAction, {});
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-[160px_160px_1fr_auto] sm:items-end" noValidate>
      <input type="hidden" name="client_id" value={clientId} />
      {taskId ? <input type="hidden" name="task_id" value={taskId} /> : null}
      <Field label="How" htmlFor="channel">
        <Select id="channel" name="channel" defaultValue="call">
          <option value="call">Call</option><option value="email">Email</option><option value="whatsapp">WhatsApp</option><option value="meeting">Meeting</option>
        </Select>
      </Field>
      <Field label="Direction" htmlFor="direction">
        <Select id="direction" name="direction" defaultValue="outgoing"><option value="outgoing">We contacted them</option><option value="incoming">They contacted us</option></Select>
      </Field>
      <Field label="Summary" htmlFor="summary" error={state.error}><Input id="summary" name="summary" placeholder="What was said or agreed" required /></Field>
      <Button type="submit" variant="secondary" disabled={pending}>{pending ? "Saving…" : "Log it"}</Button>
    </form>
  );
}

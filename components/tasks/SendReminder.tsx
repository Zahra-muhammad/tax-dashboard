"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { sendReminderAction } from "@/app/(app)/tasks/actions";
import { Button } from "@/components/ui/basics";
import { Field, FormMessage, Input, Select } from "@/components/ui/form";

/** Reminds a colleague about this task in the app (and by email if they chose that). Never the client. */
export function SendReminder({ taskId, people, assigneeId }: { taskId: string; people: { value: string; label: string }[]; assigneeId: string | null }) {
  const router = useRouter();
  const [personId, setPersonId] = useState(assigneeId && people.some((p) => p.value === assigneeId) ? assigneeId : "");
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <details className="mt-4 border-t border-divider pt-3">
      <summary className="cursor-pointer text-[13px] text-muted hover:text-ink">Remind a colleague</summary>
      <form
        className="mt-3 space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const r = await sendReminderAction({ taskIds: [taskId], personId, note: note.trim() || null }).catch(() => ({ error: "The server didn’t answer. Please try again." }));
            if ("error" in r && r.error) setMsg({ tone: "error", text: r.error });
            else {
              setMsg({ tone: "success", text: ("message" in r && r.message) || "Reminder sent." });
              setNote("");
              router.refresh();
            }
          });
        }}
      >
        <Field label="Who" htmlFor="remind_person">
          <Select id="remind_person" value={personId} onChange={(e) => setPersonId(e.target.value)} required>
            <option value="">Choose a colleague</option>
            {people.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Message (optional)" htmlFor="remind_note">
          <Input id="remind_note" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <Button type="submit" variant="secondary" disabled={pending || !personId}>
          {pending ? "Sending…" : "Send reminder"}
        </Button>
        {msg ? <FormMessage tone={msg.tone}>{msg.text}</FormMessage> : null}
      </form>
    </details>
  );
}

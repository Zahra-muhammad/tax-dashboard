"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { reassignTasksAction, type ReassignState } from "@/app/(app)/team/actions";
import { Button, EmptyState } from "@/components/ui/basics";
import { Field, FormMessage, Input, Select } from "@/components/ui/form";

export interface ReassignTask {
  id: string;
  title: string;
  detail: string;
  deadline: string;
  overdue: boolean;
}

export function BulkReassign({ tasks, people, fromName }: { tasks: ReassignTask[]; people: { id: string; name: string }[]; fromName: string }) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [assignee, setAssignee] = useState("");
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<ReassignState | null>(null);
  const [pending, start] = useTransition();
  const all = tasks.length > 0 && selected.size === tasks.length;

  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  if (tasks.length === 0) return <EmptyState title={`No open tasks for ${fromName}`} icon="🎉">Nothing to reassign.</EmptyState>;

  return (
    <div className="space-y-3" data-testid="bulk-reassign">
      <div className="flex items-center justify-between gap-3 px-5">
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={all} onChange={() => setSelected(all ? new Set() : new Set(tasks.map((t) => t.id)))} aria-label="Select all tasks" />
          Select all ({tasks.length})
        </label>
        <span className="text-[12px] text-muted">{selected.size} selected</span>
      </div>
      <ul className="max-h-[420px] divide-y divide-divider overflow-y-auto border-y border-line">
        {tasks.map((t) => (
          <li key={t.id} className="flex items-start gap-3 px-5 py-2.5">
            <input type="checkbox" className="mt-1" checked={selected.has(t.id)} onChange={() => toggle(t.id)} aria-label={`Select ${t.title}`} />
            <div className="min-w-0 flex-1">
              <Link href={`/tasks/${t.id}`} className="block truncate text-[14px] font-medium hover:underline">{t.title}</Link>
              <p className="text-[12px] text-muted">{t.detail}</p>
            </div>
            <span className={t.overdue ? "shrink-0 text-[12px] font-medium text-red-fg" : "shrink-0 text-[12px] text-muted"}>{t.deadline}</span>
          </li>
        ))}
      </ul>
      <div className="grid gap-3 px-5 pb-5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
        <Field label="Reassign to" htmlFor="reassign-to">
          <Select id="reassign-to" value={assignee} onChange={(e) => setAssignee(e.target.value)}>
            <option value="">Choose a person…</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </Field>
        <Field label="Note (optional)" htmlFor="reassign-note">
          <Input id="reassign-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Priya is on leave" />
        </Field>
        <Button
          type="button"
          disabled={pending || selected.size === 0 || !assignee}
          onClick={() =>
            start(async () => {
              const r = await reassignTasksAction({ taskIds: [...selected], assigneeId: assignee, note });
              setMsg(r);
              if (r.ok) {
                setSelected(new Set());
                setNote("");
              }
              router.refresh();
            })
          }
        >
          {pending ? "Reassigning…" : selected.size > 1 ? `Reassign ${selected.size} tasks` : "Reassign"}
        </Button>
        {msg?.error ? <div className="sm:col-span-3"><FormMessage tone="error">{msg.error}</FormMessage></div> : null}
        {msg?.ok ? <div className="sm:col-span-3"><FormMessage tone="success">{msg.message}</FormMessage></div> : null}
      </div>
    </div>
  );
}

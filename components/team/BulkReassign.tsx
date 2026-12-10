"use client";

import Link from "next/link";
import { useState } from "react";
import { AssignDialog } from "@/components/tasks/AssignDialog";
import { PriorityPill } from "@/components/tasks/PriorityPill";
import { Button, EmptyState } from "@/components/ui/basics";
import type { AssignTask } from "@/lib/team/assign";

export interface ReassignTask extends AssignTask {
  detail: string;
  deadline: string;
  overdue: boolean;
}

/** The Team panel's list: tick tasks (or all of them), then choose the person in the Assign window. */
export function BulkReassign({ tasks, emptyTitle }: { tasks: ReassignTask[]; emptyTitle: string }) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [assigning, setAssigning] = useState<AssignTask[] | null>(null);
  const chosen = tasks.filter((t) => selected.has(t.id));
  const all = tasks.length > 0 && chosen.length === tasks.length;

  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  if (tasks.length === 0) return <EmptyState title={emptyTitle} icon="🎉">Nothing to assign.</EmptyState>;

  return (
    <div className="space-y-3" data-testid="bulk-reassign">
      <div className="flex items-center justify-between gap-3 px-5 pt-3">
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={all} onChange={() => setSelected(all ? new Set() : new Set(tasks.map((t) => t.id)))} aria-label="Select all tasks" />
          Select all ({tasks.length})
        </label>
        <span className="text-[12px] text-muted">{chosen.length} selected</span>
      </div>
      <ul className="max-h-[420px] divide-y divide-divider overflow-y-auto border-y border-line">
        {tasks.map((t) => (
          <li key={t.id} className="flex items-start gap-3 px-5 py-2.5">
            <input type="checkbox" className="mt-1" checked={selected.has(t.id)} onChange={() => toggle(t.id)} aria-label={`Select ${t.title}`} />
            <div className="min-w-0 flex-1">
              <Link href={`/tasks/${t.id}`} className="block truncate text-[14px] font-medium hover:underline">{t.title}</Link>
              <p className="text-[12px] text-muted">{t.detail} <PriorityPill priority={t.priority} /></p>
            </div>
            <span className={t.overdue ? "shrink-0 text-[12px] font-medium text-red-fg" : "shrink-0 text-[12px] text-muted"}>{t.deadline}</span>
          </li>
        ))}
      </ul>
      <div className="flex justify-end px-5 pb-5">
        <Button type="button" disabled={chosen.length === 0} onClick={() => setAssigning(chosen)}>
          {chosen.length === 0 ? "Assign" : `Assign ${chosen.length} ${chosen.length === 1 ? "task" : "tasks"}`}
        </Button>
      </div>
      {assigning ? <AssignDialog tasks={assigning} onClose={() => setAssigning(null)} onAssigned={() => setSelected(new Set())} /> : null}
    </div>
  );
}

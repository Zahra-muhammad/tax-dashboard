"use client";

import { useRef, useState, type ReactNode } from "react";
import { AssignDialog } from "@/components/tasks/AssignDialog";
import { Button } from "@/components/ui/basics";
import type { AssignTask } from "@/lib/team/assign";

/**
 * "Select tasks" over a task table: tick several, or all of a filtered list, and give them to one
 * person. The table itself is drawn on the server; its checkboxes (hidden until "Select tasks" is
 * pressed) report here.
 */
export function TaskSelection({ tasks, children }: { tasks: AssignTask[]; children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(false);
  const [ids, setIds] = useState<ReadonlySet<string>>(new Set());
  // the tasks the window was opened for: they stay put while it is open
  const [assigning, setAssigning] = useState<AssignTask[] | null>(null);

  const boxes = () => [...(root.current?.querySelectorAll<HTMLInputElement>("input[data-task-id]") ?? [])];
  const read = () => {
    const all = boxes();
    const ticked = all.filter((b) => b.checked);
    const head = root.current?.querySelector<HTMLInputElement>("input[data-task-all]");
    if (head) {
      head.checked = all.length > 0 && ticked.length === all.length;
      head.indeterminate = ticked.length > 0 && ticked.length < all.length;
    }
    setIds(new Set(ticked.map((b) => b.dataset.taskId ?? "")));
  };
  const clear = () => {
    for (const b of boxes()) b.checked = false;
    read();
  };

  if (tasks.length === 0) return <>{children}</>;
  const chosen = tasks.filter((t) => ids.has(t.id));
  return (
    <div
      ref={root}
      data-selecting={on || undefined}
      className="group/select"
      onChange={(e) => {
        const box = e.target;
        if (!(box instanceof HTMLInputElement)) return;
        if (box.dataset.taskAll !== undefined) for (const b of boxes()) b.checked = box.checked;
        else if (box.dataset.taskId === undefined) return;
        read();
      }}
    >
      <div className="flex min-h-[50px] flex-wrap items-center justify-end gap-2 border-b border-line px-5 py-2">
        {on ? (
          <>
            <span className="mr-auto text-[13px] text-muted" aria-live="polite">{chosen.length} selected</span>
            <Button type="button" disabled={chosen.length === 0} onClick={() => setAssigning(chosen)}>
              {chosen.length === 0 ? "Assign" : `Assign ${chosen.length} ${chosen.length === 1 ? "task" : "tasks"}`}
            </Button>
            <Button type="button" variant="secondary" onClick={() => { clear(); setOn(false); }}>Cancel</Button>
          </>
        ) : (
          <Button type="button" variant="secondary" onClick={() => setOn(true)}>Select tasks</Button>
        )}
      </div>
      {children}
      {assigning ? <AssignDialog tasks={assigning} onClose={() => setAssigning(null)} onAssigned={clear} /> : null}
    </div>
  );
}

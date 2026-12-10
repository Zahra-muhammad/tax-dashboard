"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { assignPeopleAction, assignTasksAction, type AssignState } from "@/app/(app)/team/actions";
import { Button, cx, Pill } from "@/components/ui/basics";
import { Field, FormMessage, Input, Select } from "@/components/ui/form";
import { isIsoDate } from "@/lib/tax-rules/dates";
import { assignWarnings, LOTS_OVERDUE, PRIORITIES, PRIORITY_LABELS, type AssignPerson, type AssignTask, type Priority } from "@/lib/team/assign";

const LOOK = {
  primary: "",
  secondary: "",
  link: "text-[12px] font-medium text-azure-strong hover:underline",
} as const;

/** "Assign" / "Reassign": opens the window for these tasks. Only rendered for the Head and the Admin (the database checks again). */
export function AssignButton({ tasks, label, look = "secondary", name }: { tasks: AssignTask[]; label?: string; look?: keyof typeof LOOK; /** what it is about, read out to screen readers */ name?: string }) {
  const [open, setOpen] = useState(false);
  const text = label ?? (tasks.every((t) => t.assigneeId) ? "Reassign" : "Assign");
  const inner = (
    <>
      {text}
      {name ? <span className="sr-only"> {name}</span> : null}
    </>
  );
  return (
    <>
      {look === "link" ? (
        <button type="button" className={LOOK.link} onClick={() => setOpen(true)}>{inner}</button>
      ) : (
        <Button type="button" variant={look} onClick={() => setOpen(true)}>{inner}</Button>
      )}
      {open ? <AssignDialog tasks={tasks} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

const ROLE = { staff: null, head: "Head", admin: "Admin" } as const;

/**
 * Choose the person (everyone's workload next to their name), a finish-by date, a priority and a
 * note. Nothing changes until the Assign button is pressed.
 */
export function AssignDialog({ tasks, onClose, onAssigned }: { tasks: AssignTask[]; onClose: () => void; onAssigned?: () => void }) {
  const router = useRouter();
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const single = tasks.length === 1 ? (tasks[0] ?? null) : null;
  const [people, setPeople] = useState<AssignPerson[] | null>(null);
  const [today, setToday] = useState("");
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(tasks.map((t) => t.id)));
  const [personId, setPersonId] = useState("");
  const [dueOn, setDueOn] = useState(single?.dueOn ?? "");
  const [priority, setPriority] = useState<Priority | "">(single?.priority ?? "");
  const [note, setNote] = useState("");
  const [state, setState] = useState<AssignState>({});
  const [pending, start] = useTransition();

  useEffect(() => {
    ref.current?.showModal();
    let gone = false;
    void assignPeopleAction()
      .catch(() => ({ error: "The connection was lost. Close this window and try again." }))
      .then((r) => {
        if (gone) return;
        if ("error" in r) setState({ error: r.error });
        else {
          setPeople(r.people);
          setToday(r.today);
        }
      });
    return () => {
      gone = true;
    };
  }, []);

  function close() {
    onClose();
    // the lists behind the window show the change (after the window has gone: its own row may leave the list)
    if (state.ok) router.refresh();
  }

  const selected = tasks.filter((t) => chosen.has(t.id));
  const person = people?.find((p) => p.id === personId) ?? null;
  const warnings = isIsoDate(today) ? assignWarnings({ person, tasks: selected, dueOn: dueOn || null, today }) : [];

  function assign() {
    start(async () => {
      const r = await assignTasksAction({
        taskIds: selected.map((t) => t.id),
        assigneeId: personId,
        // one task: what the form shows is what it gets. Several: empty means "leave each task's own"
        dueOn: dueOn || (single?.dueOn ? null : undefined),
        priority: priority || undefined,
        note,
      }).catch(() => ({ error: "The connection was lost. Check the task's History before trying again." }) as AssignState);
      setState(r);
      if (r.ok) onAssigned?.();
    });
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={close}
      className="m-auto w-[min(560px,calc(100vw-24px))] rounded-[16px] border border-line bg-card p-0 text-left text-[13.5px] font-normal text-ink shadow-xl backdrop:bg-black/45"
    >
      <div className="flex max-h-[min(86vh,760px)] flex-col" data-testid="assign-dialog">
        <div className="border-b border-line px-5 py-4">
          <h2 id={titleId} className="text-[16px] font-semibold">{single ? (single.assigneeId ? "Reassign this work" : "Assign this work") : "Assign work"}</h2>
          <p className="mt-0.5 text-[12.5px] text-muted">{single ? single.title : `${selected.length} of ${tasks.length} tasks chosen`}</p>
        </div>

        {state.ok ? (
          <div className="space-y-4 p-5">
            <FormMessage tone="success">{state.message}</FormMessage>
            <div className="flex justify-end"><Button type="button" autoFocus onClick={() => ref.current?.close()}>Done</Button></div>
          </div>
        ) : (
          <>
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
              {single ? null : (
                <fieldset>
                  <legend className="mb-1.5 text-[12.5px] font-medium">Tasks</legend>
                  <ul className="max-h-40 space-y-1 overflow-y-auto rounded-[10px] border border-line p-2">
                    {tasks.map((t) => (
                      <li key={t.id}>
                        <label className="flex items-start gap-2 rounded-[7px] px-1.5 py-1 text-[13px] hover:bg-hover">
                          <input
                            type="checkbox"
                            className="mt-0.5"
                            checked={chosen.has(t.id)}
                            onChange={(e) =>
                              setChosen((s) => {
                                const next = new Set(s);
                                if (e.target.checked) next.add(t.id);
                                else next.delete(t.id);
                                return next;
                              })
                            }
                          />
                          {t.title}
                        </label>
                      </li>
                    ))}
                  </ul>
                </fieldset>
              )}

              <fieldset>
                <legend className="mb-1.5 text-[12.5px] font-medium">Who takes it</legend>
                {people === null ? (
                  state.error ? null : <p className="text-[13px] text-muted" role="status">Looking up everyone&apos;s work…</p>
                ) : (
                  <ul className="max-h-64 divide-y divide-divider overflow-y-auto rounded-[10px] border border-line">
                    {people.map((p) => (
                      <li key={p.id}>
                        <label className={cx("flex cursor-pointer flex-wrap items-center gap-x-2.5 gap-y-0.5 px-3 py-2 hover:bg-hover", personId === p.id && "bg-azure-soft")}>
                          <input type="radio" name="assign-person" value={p.id} checked={personId === p.id} onChange={() => setPersonId(p.id)} />
                          <span className="min-w-0 flex-1 font-medium">
                            {p.name}
                            {ROLE[p.role] ? <span className="ml-1.5 text-[12px] font-normal text-muted">{ROLE[p.role]}</span> : null}
                            {single?.assigneeId === p.id ? <span className="ml-1.5 text-[12px] font-normal text-muted">has it now</span> : null}
                          </span>
                          <span className="text-[12px] tabular-nums text-muted">
                            {p.open} open · {p.dueThisWeek} due this week ·{" "}
                            {p.overdue >= LOTS_OVERDUE ? <Pill tone="red">{p.overdue} overdue</Pill> : <span className={cx(p.overdue > 0 && "font-medium text-red-fg")}>{p.overdue} overdue</span>}
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                )}
              </fieldset>

              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Finish by (optional)" htmlFor="assign-due" hint={single ? "Our own date. The legal deadline doesn't change." : "Empty = leave each task's own date."}>
                  <Input id="assign-due" type="date" min={today || undefined} value={dueOn} onChange={(e) => setDueOn(e.target.value)} />
                </Field>
                <Field label="Priority" htmlFor="assign-priority">
                  <Select id="assign-priority" value={priority} onChange={(e) => setPriority(e.target.value as Priority | "")}>
                    {single ? null : <option value="">Leave as it is</option>}
                    {PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABELS[p]}</option>)}
                  </Select>
                </Field>
                <div className="sm:col-span-2">
                  <Field label="Note to the person (optional)" htmlFor="assign-note">
                    <Input id="assign-note" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Priya is on leave, the client's file is in Documents" />
                  </Field>
                </div>
              </div>

              {warnings.length > 0 ? (
                <div className="rounded-[10px] bg-amber-bg px-3.5 py-2.5 text-[13px] text-amber-fg" role="status" data-testid="assign-warning">
                  {warnings.map((w) => <p key={w}>{w}</p>)}
                </div>
              ) : null}
              {state.error ? <FormMessage tone="error">{state.error}</FormMessage> : null}
            </div>
            <div className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-3.5">
              <Button type="button" variant="secondary" onClick={() => ref.current?.close()}>Cancel</Button>
              <Button type="button" disabled={pending || !person || selected.length === 0} onClick={assign}>
                {pending ? "Assigning…" : person ? `Assign ${single ? "" : `${selected.length} ${selected.length === 1 ? "task" : "tasks"} `}to ${person.name}` : "Choose a person"}
              </Button>
            </div>
          </>
        )}
      </div>
    </dialog>
  );
}

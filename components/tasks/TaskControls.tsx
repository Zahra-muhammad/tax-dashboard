"use client";

import { useRouter } from "next/navigation";
import { useActionState, useState, useTransition } from "react";
import {
  addChecklistItemAction,
  addCommentAction,
  moveStageAction,
  requestMissingDocumentsAction,
  sendDraftForApprovalAction,
  signOffAction,
  skipTaskAction,
  stopRecurrenceAction,
  toggleChecklistAction,
  updateTaskDetailsAction,
  type TaskActionState,
} from "@/app/(app)/tasks/actions";
import { Button, cx } from "@/components/ui/basics";
import { Field, FormMessage, Input, Select } from "@/components/ui/form";

function useAction() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const run = (fn: () => Promise<TaskActionState>) =>
    start(async () => {
      const r = await fn();
      setMsg(r.error ? { tone: "error", text: r.error } : r.message ? { tone: "success", text: r.message } : null);
      router.refresh();
    });
  return { pending, msg, run };
}

/** Stage bar: click the next stage to move on; going back asks for a reason. */
export function StageBar({ taskId, stages, current, locked }: { taskId: string; stages: string[]; current: string; locked: boolean }) {
  const { pending, msg, run } = useAction();
  const at = stages.indexOf(current);
  return (
    <div>
      <ol className="flex flex-wrap gap-1.5" aria-label="Stages">
        {stages.map((s, i) => {
          const done = i < at;
          const isCurrent = i === at;
          return (
            <li key={s}>
              <button
                type="button"
                disabled={pending || locked || isCurrent}
                aria-current={isCurrent ? "step" : undefined}
                onClick={() => {
                  if (i < at) {
                    const reason = window.prompt(`Move back to "${s}"? Please give a reason.`);
                    if (!reason || reason.trim().length < 3) return;
                    run(() => moveStageAction(taskId, s, reason.trim()));
                  } else {
                    run(() => moveStageAction(taskId, s));
                  }
                }}
                className={cx(
                  "h-8 rounded-full border px-3 text-[12px] font-medium transition-colors",
                  isCurrent && "border-ink bg-ink text-on-ink",
                  done && "border-green-bg bg-green-bg text-green-fg",
                  !isCurrent && !done && "border-line-strong bg-card text-muted hover:text-ink",
                  locked && "cursor-not-allowed opacity-80",
                )}
              >
                {done ? "✓ " : ""}
                {s}
              </button>
            </li>
          );
        })}
      </ol>
      {msg ? <div className="mt-2"><FormMessage tone={msg.tone}>{msg.text}</FormMessage></div> : null}
    </div>
  );
}

export function ChecklistItem({ id, taskId, label, required, received }: { id: string; taskId: string; label: string; required: boolean; received: boolean }) {
  const { pending, msg, run } = useAction();
  return (
    <li className="flex items-start gap-3 px-5 py-2.5">
      <input
        type="checkbox"
        className="mt-1 size-4"
        checked={received}
        disabled={pending}
        aria-label={label}
        onChange={(e) => run(() => toggleChecklistAction(id, e.target.checked, taskId))}
      />
      <span className={cx("flex-1 text-[14px]", received && "text-muted line-through")}>
        {label}
        {!required ? <span className="ml-2 text-[12px] text-faint">if applicable</span> : null}
        {msg?.tone === "error" ? <span className="block text-[12px] text-red-fg">{msg.text}</span> : null}
      </span>
    </li>
  );
}

export function AddChecklistItem({ taskId }: { taskId: string }) {
  const [state, action, pending] = useActionState<TaskActionState, FormData>(addChecklistItemAction, {});
  return (
    <form action={action} className="flex flex-wrap items-start gap-2">
      <input type="hidden" name="task_id" value={taskId} />
      <Input name="label" placeholder="Add an item" aria-label="New checklist item" className="h-9 max-w-xs" />
      <Select name="kind" aria-label="Kind" className="h-9 w-36"><option value="document">Document</option><option value="information">Information</option></Select>
      <Button type="submit" variant="secondary" disabled={pending}>Add</Button>
      {state.error ? <span className="w-full text-[12px] text-red-fg">{state.error}</span> : null}
    </form>
  );
}

export function TaskButtons({
  taskId,
  isReturn,
  canSignOff,
  signedOff,
  canFile,
  finalStage,
  missingCount,
  calculation,
}: {
  taskId: string;
  isReturn: boolean;
  canSignOff: boolean;
  signedOff: boolean;
  canFile: boolean;
  finalStage: string;
  missingCount: number;
  /** A CT or VAT return: the reviewer signs off by approving the calculation, and Filed waits for it. */
  calculation?: { approved: boolean };
}) {
  const { pending, msg, run } = useAction();
  const blockedByCalc = calculation !== undefined && !calculation.approved;
  const fileBlocked = (isReturn && !signedOff) || blockedByCalc;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" disabled={pending || missingCount === 0} onClick={() => run(() => requestMissingDocumentsAction(taskId))}>
          Request missing documents{missingCount ? ` (${missingCount})` : ""}
        </Button>
        <Button type="button" variant="secondary" disabled={pending} onClick={() => run(() => sendDraftForApprovalAction(taskId))}>
          Send draft for client approval
        </Button>
        {canSignOff && !signedOff && !calculation ? (
          <Button type="button" variant="secondary" disabled={pending} onClick={() => run(() => signOffAction(taskId))}>
            Reviewer sign-off
          </Button>
        ) : null}
        {canFile ? (
          <Button
            type="button"
            disabled={pending || fileBlocked}
            title={blockedByCalc ? "The reviewer must approve the calculation first" : isReturn && !signedOff ? "The reviewer must sign off first" : undefined}
            onClick={() => run(() => moveStageAction(taskId, finalStage))}
          >
            {isReturn ? "Mark filed" : `Mark ${finalStage.toLowerCase()}`}
          </Button>
        ) : null}
      </div>
      {blockedByCalc ? (
        <p className="text-[12px] text-muted" data-testid="filed-blocked">Mark filed is blocked until the reviewer approves the calculation (the approval is their sign-off).</p>
      ) : isReturn && !signedOff ? (
        <p className="text-[12px] text-muted">Nothing can be marked Filed until the reviewer has signed it off.</p>
      ) : null}
      {msg ? <FormMessage tone={msg.tone}>{msg.text}</FormMessage> : null}
    </div>
  );
}

interface Option {
  value: string;
  label: string;
}

export function TaskDetailsForm({
  task,
  staff,
  canAssign,
}: {
  task: { id: string; fta_reference: string | null; fta_query_reply_by: string | null; notes: string | null; assignee_id: string | null; reviewer_id: string | null };
  staff: Option[];
  canAssign: boolean;
}) {
  const [state, action, pending] = useActionState<TaskActionState, FormData>(updateTaskDetailsAction, {});
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2" noValidate>
      <input type="hidden" name="id" value={task.id} />
      {state.error ? <div className="sm:col-span-2"><FormMessage tone="error">{state.error}</FormMessage></div> : null}
      {state.ok ? <div className="sm:col-span-2"><FormMessage tone="success">{state.message}</FormMessage></div> : null}
      <Field label="Assignee" htmlFor="assignee_id" hint={canAssign ? undefined : "Only the Head of department can reassign."}>
        <Select id="assignee_id" name="assignee_id" defaultValue={task.assignee_id ?? ""} disabled={!canAssign}>
          <option value="">Unassigned</option>
          {staff.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </Select>
      </Field>
      <Field label="Reviewer" htmlFor="reviewer_id">
        <Select id="reviewer_id" name="reviewer_id" defaultValue={task.reviewer_id ?? ""} disabled={!canAssign}>
          <option value="">None</option>
          {staff.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </Select>
      </Field>
      <Field label="FTA reference" htmlFor="fta_reference" error={state.fieldErrors?.fta_reference}>
        <Input id="fta_reference" name="fta_reference" defaultValue={task.fta_reference ?? ""} />
      </Field>
      <Field label="FTA query: reply by" htmlFor="fta_query_reply_by" error={state.fieldErrors?.fta_query_reply_by}>
        <Input id="fta_query_reply_by" name="fta_query_reply_by" type="date" defaultValue={task.fta_query_reply_by ?? ""} />
      </Field>
      <Field label="Change the legal deadline by hand" htmlFor="manual_deadline" hint="Only when the rule doesn't fit. It is marked as entered by hand." error={state.fieldErrors?.manual_deadline}>
        <Input id="manual_deadline" name="manual_deadline" type="date" />
      </Field>
      <div className="sm:col-span-2">
        <Field label="Notes" htmlFor="notes">
          <textarea id="notes" name="notes" rows={3} defaultValue={task.notes ?? ""} className="w-full rounded-[10px] border border-line-strong bg-card p-3 text-[14px] focus:border-ink focus:outline-none" />
        </Field>
      </div>
      <div className="sm:col-span-2"><Button type="submit" variant="secondary" disabled={pending}>{pending ? "Saving…" : "Save details"}</Button></div>
    </form>
  );
}

export function CommentForm({ taskId }: { taskId: string }) {
  const [state, action, pending] = useActionState<TaskActionState, FormData>(addCommentAction, {});
  return (
    <form action={action} className="flex flex-wrap items-start gap-2">
      <input type="hidden" name="task_id" value={taskId} />
      <Input name="body" placeholder="Write a comment" aria-label="Comment" className="flex-1" />
      <Button type="submit" variant="secondary" disabled={pending}>Post</Button>
      {state.error ? <span className="w-full text-[12px] text-red-fg">{state.error}</span> : null}
    </form>
  );
}

export function SkipOrStop({ taskId, recurrenceId }: { taskId: string; recurrenceId: string | null }) {
  const [skipState, skipAction, skipPending] = useActionState<TaskActionState, FormData>(skipTaskAction, {});
  const [stopState, stopAction, stopPending] = useActionState<TaskActionState, FormData>(stopRecurrenceAction, {});
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <form action={skipAction} className="space-y-2">
        <input type="hidden" name="task_id" value={taskId} />
        <Field label="Skip this period" htmlFor="skip_reason" error={skipState.error}>
          <Input id="skip_reason" name="reason" placeholder="Reason (required)" />
        </Field>
        <Button type="submit" variant="danger" disabled={skipPending}>Skip period</Button>
        {skipState.ok ? <FormMessage tone="success">{skipState.message}</FormMessage> : null}
      </form>
      {recurrenceId ? (
        <form action={stopAction} className="space-y-2">
          <input type="hidden" name="recurrence_id" value={recurrenceId} />
          <Field label="Stop the repeat" htmlFor="stop_reason" error={stopState.error}>
            <Input id="stop_reason" name="reason" placeholder="Reason (required)" />
          </Field>
          <Button type="submit" variant="danger" disabled={stopPending}>Stop repeating</Button>
          {stopState.ok ? <FormMessage tone="success">{stopState.message}</FormMessage> : null}
        </form>
      ) : null}
    </div>
  );
}

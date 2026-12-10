import Link from "next/link";
import { cx, TaxDot } from "@/components/ui/basics";
import { openWorkFirst } from "@/lib/clients/services";
import type { WorkItem } from "@/lib/data/task-page";
import { OPEN_TASK_STATUSES } from "@/lib/tasks";
import { dubaiToday } from "@/lib/tax-rules/dates";

const isOpen = (w: WorkItem) => (OPEN_TASK_STATUSES as readonly string[]).includes(w.status);

/** The piece of work the Services tab opens with: the most pressing open one, else the newest. */
export function firstWork(work: WorkItem[]): WorkItem | undefined {
  return openWorkFirst(work.filter(isOpen))[0] ?? work[0];
}

/**
 * The client's work, one chip each, above the piece being looked at: the same on the
 * client's Services tab and on a task's own page. Finished work folds away. Hidden when
 * there is only one.
 */
export function WorkPicker({ work, current, hrefFor }: { work: WorkItem[]; current: string; hrefFor: (taskId: string) => string }) {
  if (work.length < 2) return null;
  const open = openWorkFirst(work.filter(isOpen));
  const finished = work.filter((w) => !isOpen(w));
  const today = dubaiToday();
  const chip = (w: WorkItem) => {
    const on = w.id === current;
    const late = isOpen(w) && w.legal_deadline !== null && w.legal_deadline < today;
    return (
      <li key={w.id}>
        <Link
          href={hrefFor(w.id)}
          aria-current={on ? "true" : undefined}
          scroll={false}
          className={cx(
            "flex min-h-8 items-center gap-2 rounded-[16px] border px-3 py-1 text-[12.5px] leading-tight transition-colors",
            on ? "border-ink bg-ink font-medium text-on-ink" : "border-line-strong bg-card text-ink-2 hover:bg-hover",
          )}
        >
          <TaxDot tax={w.service.tax} />
          <span>
            {w.service.short_name}
            {w.period_label ? ` · ${w.period_label}` : ""}
            {late ? <span className={cx("font-medium", on ? "text-on-ink" : "text-red-text")}> · overdue</span> : null}
          </span>
        </Link>
      </li>
    );
  };
  return (
    <nav aria-label="This client's work" className="mb-5 space-y-2">
      {open.length ? <ul className="flex flex-wrap gap-1.5">{open.map(chip)}</ul> : null}
      {finished.length ? (
        <details open={finished.some((w) => w.id === current)}>
          <summary className="cursor-pointer text-[12.5px] text-muted hover:text-ink">{finished.length} finished</summary>
          <ul className="mt-2 flex flex-wrap gap-1.5">{finished.map(chip)}</ul>
        </details>
      ) : null}
    </nav>
  );
}

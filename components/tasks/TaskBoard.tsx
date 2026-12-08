"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { moveStageAction } from "@/app/(app)/tasks/actions";
import { cx, EmptyState, Pill, TaxDot, type TaxKey } from "@/components/ui/basics";
import { FormMessage } from "@/components/ui/form";

export interface BoardCard {
  id: string;
  clientName: string;
  serviceName: string;
  tax: TaxKey;
  periodLabel: string | null;
  stage: string;
  dayLabel: string;
  dayTone: "grey" | "amber" | "red" | "green";
  deadlineLabel: string | null;
  deadlineTone: "grey" | "amber" | "red" | "green";
}

export interface BoardGroup {
  key: string;
  title: string;
  stages: string[];
  cards: BoardCard[];
}

/**
 * Columns = stages. Drag a card to another column to move it (moving back asks for a reason).
 * `readOnly` (preview mode) shows the same board with dragging switched off.
 */
export function TaskBoard({ groups, readOnly = false }: { groups: BoardGroup[]; readOnly?: boolean }) {
  const router = useRouter();
  const [dragging, setDragging] = useState<{ id: string; group: string; stage: string } | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (groups.every((g) => g.cards.length === 0)) return <EmptyState title="No tasks here 🎉" icon="✓" />;

  function drop(group: BoardGroup, stage: string) {
    setOver(null);
    const d = dragging;
    setDragging(null);
    if (!d || d.group !== group.key || d.stage === stage) return;
    let reason: string | undefined;
    if (group.stages.indexOf(stage) < group.stages.indexOf(d.stage)) {
      const r = window.prompt(`Moving back to "${stage}". Why?`);
      if (!r || r.trim().length < 3) return;
      reason = r.trim();
    }
    start(async () => {
      setError(null);
      const res = await moveStageAction(d.id, stage, reason);
      if (res.error) setError(res.error);
      router.refresh();
    });
  }

  return (
    <div className="space-y-6" aria-busy={pending}>
      {error ? <FormMessage tone="error">{error}</FormMessage> : null}
      {groups
        .filter((g) => g.cards.length > 0)
        .map((g) => (
          <section key={g.key}>
            <h3 className="mb-2 px-1 text-[13px] font-medium text-muted">{g.title}</h3>
            <div className="flex gap-3 overflow-x-auto pb-2">
              {g.stages.map((stage) => {
                const cards = g.cards.filter((c) => c.stage === stage);
                const id = `${g.key}:${stage}`;
                return (
                  <div
                    key={stage}
                    onDragOver={(e) => {
                      if (dragging?.group === g.key) {
                        e.preventDefault();
                        setOver(id);
                      }
                    }}
                    onDragLeave={() => setOver((o) => (o === id ? null : o))}
                    onDrop={() => drop(g, stage)}
                    className={cx("w-60 shrink-0 rounded-card border bg-canvas p-2", over === id ? "border-ink" : "border-line")}
                  >
                    <p className="mb-2 flex items-center justify-between px-1 text-[12px] font-medium">
                      {stage}
                      <span className="text-muted">{cards.length}</span>
                    </p>
                    <ul className="space-y-2">
                      {cards.map((c) => (
                        <li
                          key={c.id}
                          draggable={!readOnly}
                          onDragStart={readOnly ? undefined : () => setDragging({ id: c.id, group: g.key, stage })}
                          onDragEnd={readOnly ? undefined : () => setDragging(null)}
                          className={cx("rounded-[10px] border border-line bg-card p-2.5", !readOnly && "cursor-grab active:cursor-grabbing")}
                        >
                          <Link href={`/tasks/${c.id}`} className="block text-[13px] font-medium hover:underline">
                            {c.clientName}
                          </Link>
                          <p className="mt-0.5 flex items-center gap-1.5 text-[12px] text-muted">
                            <TaxDot tax={c.tax} />
                            {c.serviceName}
                            {c.periodLabel ? ` · ${c.periodLabel}` : ""}
                          </p>
                          <div className="mt-2 flex flex-wrap gap-1">
                            <Pill tone={c.dayTone}>{c.dayLabel}</Pill>
                            {c.deadlineLabel ? <Pill tone={c.deadlineTone}>{c.deadlineLabel}</Pill> : null}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>
          </section>
        ))}
    </div>
  );
}

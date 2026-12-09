/**
 * The parts of the client page's top section (layout reference:
 * docs/design/client_page_reference.jpg, with FinApt's own content and colours).
 * All server-rendered; the data comes from lib/data/client-overview.ts.
 */
import Link from "next/link";
import { cx, EmptyState, TaxDot, type TaxKey } from "@/components/ui/basics";
import { Icon, type IconName } from "@/components/ui/icons";
import type { ActivityItem, ChangeEntry, OnboardingStep, WaitingSummary } from "@/lib/clients/overview";
import type { StageBar } from "@/lib/data/client-overview";
import { dubaiDateOf, fmtDateTime } from "@/lib/format";
import { formatAed } from "@/lib/money";
import { formatDate, isIsoDate, type IsoDate } from "@/lib/tax-rules/dates";

/** A date for display: plain dates as they are, timestamps as their Dubai date. */
export function dayText(v: string | null): string {
  if (!v) return "";
  const d = v.length > 10 ? dubaiDateOf(v) : v;
  return isIsoDate(d) ? formatDate(d) : "";
}

// ------------------------------------------------------------- the timeline
export function OnboardingTimeline({ steps }: { steps: OnboardingStep[] }) {
  return (
    <section aria-label="Onboarding" className="rounded-card bg-soft px-5 py-4" data-testid="onboarding">
      <ol className="grid gap-4 sm:grid-cols-4 sm:gap-2">
        {steps.map((s, i) => {
          const later = !s.done && !s.current;
          return (
            <li key={s.key} className="relative flex items-start gap-3 sm:block" aria-current={s.current ? "step" : undefined}>
              <div className="flex items-center sm:mb-2">
                <span
                  className={cx(
                    "relative z-10 flex size-6 shrink-0 items-center justify-center rounded-full",
                    s.done ? "bg-ink text-on-ink" : s.current ? "bg-card text-teal ring-2 ring-teal" : "bg-card text-faint ring-1 ring-line-strong",
                  )}
                >
                  {s.done ? <Icon name="check" size={14} /> : s.current ? <span className="size-2 rounded-full bg-teal" /> : null}
                </span>
                {/* the dotted line to the next step (laptop) */}
                {i < steps.length - 1 ? <span aria-hidden className="ml-2 hidden h-px flex-1 border-t-2 border-dotted border-line-strong sm:block" /> : null}
              </div>
              <div className="min-w-0">
                <p className={cx("text-[14px] font-semibold", later && "text-muted", s.current && "text-teal-strong")}>{s.label}</p>
                <p className={cx("text-[12.5px]", s.current ? "text-teal-strong" : "text-muted")}>
                  {s.done ? (s.at ? dayText(s.at) : (s.note ?? "Done")) : s.current ? (s.note ?? "In progress") : (s.note ?? "Not yet")}
                  <span className="sr-only">{s.done ? " (done)" : s.current ? " (current step)" : " (later)"}</span>
                </p>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

// ------------------------------------------------------------- status box
const BOX: Record<WaitingSummary["headline"]["tone"], { box: string; icon: IconName; iconClass: string }> = {
  red: { box: "border-red-bg bg-red-bg/60", icon: "alert", iconClass: "text-red-fg" },
  amber: { box: "border-amber-bg bg-amber-bg/60", icon: "clock", iconClass: "text-amber-fg" },
  blue: { box: "border-blue-bg bg-blue-bg/60", icon: "landmark", iconClass: "text-blue-fg" },
  green: { box: "border-green-bg bg-green-bg/60", icon: "check", iconClass: "text-green-fg" },
  grey: { box: "border-line bg-soft", icon: "check", iconClass: "text-muted" },
};
const WHO: Record<string, string> = { client: "Waiting for the client", fta: "Waiting for the FTA", finapt: "With FinApt" };

export function StatusBox({ waiting }: { waiting: WaitingSummary }) {
  const h = waiting.headline;
  const s = BOX[h.tone];
  return (
    <section className={cx("rounded-card border px-4 py-3.5", s.box)} data-testid="status-box">
      <div className="flex items-start gap-3">
        <Icon name={s.icon} size={18} className={cx("mt-0.5 shrink-0", s.iconClass)} />
        <div className="min-w-0">
          <p className="text-[12px] font-medium tracking-wide text-ink-2 uppercase">{WHO[h.who]}</p>
          <p className="mt-0.5 text-[14.5px] leading-snug font-medium">
            {h.taskId ? (
              <Link href={`/tasks/${h.taskId}`} className="hover:underline">
                {h.text}
              </Link>
            ) : (
              h.text
            )}
          </p>
          {waiting.others.length ? (
            <ul className="mt-1.5 space-y-0.5 text-[13px] text-ink-2">
              {waiting.others.map((o, i) => (
                <li key={i}>
                  {o.taskId ? (
                    <Link href={`/tasks/${o.taskId}`} className="hover:underline">
                      {o.text}
                    </Link>
                  ) : (
                    o.text
                  )}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </div>
    </section>
  );
}

// ------------------------------------------------------------ three numbers
export function BigNumbers({
  clientId,
  next,
  openServices,
  outstandingFils,
  openInvoices,
}: {
  clientId: string;
  next: { taskId: string; date: IsoDate; days: number; service: string } | null;
  openServices: number;
  outstandingFils: number;
  openInvoices: number;
}) {
  const countdown = !next ? "" : next.days < 0 ? `${-next.days} days overdue` : next.days === 0 ? "due today" : `in ${next.days} ${next.days === 1 ? "day" : "days"}`;
  const cells = [
    {
      key: "deadline",
      label: "Next legal deadline",
      value: next ? formatDate(next.date).slice(0, -5) : "None",
      unit: next ? countdown : "",
      sub: next ? next.service : "No open work with a legal deadline",
      href: next ? `/tasks/${next.taskId}` : `/clients/${clientId}?tab=services`,
      tone: next && next.days < 0 ? "text-red-text" : next && next.days <= 14 ? "text-amber-text" : "text-muted",
    },
    {
      key: "services",
      label: "Open services",
      value: String(openServices),
      unit: openServices === 1 ? "service" : "services",
      sub: "See them all",
      href: `/clients/${clientId}?tab=services`,
      tone: "text-muted",
    },
    {
      key: "outstanding",
      label: "Outstanding",
      value: formatAed(outstandingFils),
      unit: "",
      sub: openInvoices ? `${openInvoices} unpaid ${openInvoices === 1 ? "invoice" : "invoices"}` : "Nothing unpaid",
      href: `/clients/${clientId}?tab=fees`,
      tone: "text-muted",
    },
  ];
  return (
    <section className="grid rounded-card border border-line bg-card sm:grid-cols-3" data-testid="big-numbers">
      {cells.map((c, i) => (
        <Link key={c.key} href={c.href} className={cx("block px-5 py-4 hover:bg-hover/70", i > 0 && "border-t border-line sm:border-t-0 sm:border-l")} data-testid={`number-${c.key}`}>
          <p className="text-[11.5px] font-medium tracking-wide text-muted uppercase">{c.label}</p>
          <p className="mt-1 flex flex-wrap items-baseline gap-x-2">
            <span className="text-[28px] leading-tight font-normal tracking-tight tabular-nums">{c.value}</span>
            {c.unit ? <span className={cx("text-[13px]", c.tone)}>{c.unit}</span> : null}
          </p>
          <p className="mt-0.5 truncate text-[13px] text-muted">{c.sub}</p>
        </Link>
      ))}
    </section>
  );
}

// ------------------------------------------------------------ what changed
export function WhatChanged({ changes, historyHref }: { changes: ChangeEntry[]; historyHref: string }) {
  return (
    <section className="rounded-card border border-line bg-card px-5 pt-4 pb-2" data-testid="what-changed">
      <div className="flex items-baseline justify-between gap-3 border-b border-dashed border-line pb-3">
        <h2 className="text-[16px] font-semibold">What changed</h2>
        <Link href={historyHref} className="text-[13px] text-muted hover:text-ink hover:underline">
          Full history
        </Link>
      </div>
      {changes.length === 0 ? (
        <p className="py-4 text-[13.5px] text-muted">No changes to the record since it was created.</p>
      ) : (
        <ul className="divide-y divide-divider">
          {changes.flatMap((e, i) =>
            e.changes.slice(0, 3).map((c) => (
              <li key={`${i}-${c.field}`} className="grid gap-1 py-3 sm:grid-cols-[160px_1fr] sm:gap-4">
                <span className="text-[13px] text-muted">{c.label}</span>
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-x-2 font-mono text-[13px]">
                    <s className="text-muted decoration-muted">{c.before}</s>
                    <Icon name="arrowRight" size={13} className="text-faint" />
                    <span className="font-medium text-teal-strong">{c.after}</span>
                  </span>
                  <span className="block text-[12px] text-muted">
                    Changed by {e.who}, {fmtDateTime(e.at)}
                  </span>
                </span>
              </li>
            )),
          )}
        </ul>
      )}
    </section>
  );
}

// ------------------------------------------------------- one bar per service
export function StageBars({ bars }: { bars: StageBar[] }) {
  return (
    <section className="rounded-card border border-line bg-card px-5 pt-4 pb-2">
      <h2 className="pb-3 text-[16px] font-semibold">Open services</h2>
      {bars.length === 0 ? (
        <div className="border-t border-divider">
          <EmptyState title="No open work 🎉" />
        </div>
      ) : (
        <ul className="divide-y divide-divider border-t border-divider">
          {bars.map((b) => {
            const at = Math.max(0, b.stages.indexOf(b.stage));
            return (
              <li key={b.taskId} className="py-3">
                <Link href={`/tasks/${b.taskId}`} className="block hover:opacity-80">
                  <span className="flex items-center justify-between gap-3">
                    <span className="flex min-w-0 items-center gap-2 text-[14px] font-medium">
                      <TaxDot tax={b.tax as TaxKey} />
                      <span className="truncate">
                        {b.service}
                        {b.period ? <span className="font-normal text-muted"> · {b.period}</span> : null}
                      </span>
                    </span>
                    <span className="shrink-0 text-[12.5px] text-muted">
                      Step {at + 1} of {b.stages.length}: <span className="text-ink">{b.stage}</span>
                    </span>
                  </span>
                  <span className="mt-2 flex gap-1" aria-hidden>
                    {b.stages.map((st, i) => (
                      <span key={st} title={st} className={cx("h-1.5 flex-1 rounded-full", i < at ? "bg-ink" : i === at ? "bg-teal" : "bg-track")} />
                    ))}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- activity
const ACT: Record<ActivityItem["kind"], { icon: IconName; className: string }> = {
  email: { icon: "outbox", className: "bg-blue-bg text-blue-fg" },
  document: { icon: "file", className: "bg-amber-bg text-amber-fg" },
  call: { icon: "phone", className: "bg-soft text-ink-2" },
  meeting: { icon: "team", className: "bg-soft text-ink-2" },
  message: { icon: "message", className: "bg-soft text-ink-2" },
  stage: { icon: "arrowRight", className: "bg-teal-soft text-teal-strong" },
  payment: { icon: "check", className: "bg-green-bg text-green-fg" },
};

export function ActivityList({ items }: { items: ActivityItem[] }) {
  return (
    <section className="rounded-card border border-line bg-card px-4 pt-4 pb-2" data-testid="activity">
      <h2 className="pb-3 text-[16px] font-semibold">Activity</h2>
      {items.length === 0 ? (
        <div className="border-t border-divider">
          <EmptyState title="Nothing yet" />
        </div>
      ) : (
        <ol className="border-t border-divider">
          {items.map((a, i) => {
            const s = ACT[a.kind];
            const body = (
              <>
                <span aria-hidden className={cx("flex size-7 shrink-0 items-center justify-center rounded-full", s.className)}>
                  <Icon name={s.icon} size={14} />
                </span>
                <span className="min-w-0">
                  <span className="block text-[13.5px] leading-snug font-semibold">{a.title}</span>
                  {a.detail ? <span className="block truncate text-[12.5px] text-muted">{a.detail}</span> : null}
                  <span className="block text-[12px] text-faint">{a.at.length > 10 ? fmtDateTime(a.at) : dayText(a.at)}</span>
                </span>
              </>
            );
            return (
              <li key={i} className="border-b border-divider last:border-0">
                {a.href ? (
                  <Link href={a.href} className="flex items-start gap-2.5 py-2.5 hover:bg-hover/70">
                    {body}
                  </Link>
                ) : (
                  <div className="flex items-start gap-2.5 py-2.5">{body}</div>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

import Link from "next/link";
import type { ReactNode } from "react";
import { EVENT_KIND } from "@/components/calendar/kinds";
import { CountUp } from "@/components/motion/CountUp";
import { Reveal } from "@/components/motion/Reveal";
import { SlidingTabs } from "@/components/motion/SlidingTabs";
import { Button, ButtonLink, cx, EmptyState, Pill, type PillTone } from "@/components/ui/basics";
import { FormMessage } from "@/components/ui/form";
import { Icon, type IconName } from "@/components/ui/icons";
import type { Role } from "@/lib/auth/permissions";
import type { EventKind } from "@/lib/calendar";
import type { Dashboard, SlipItem, SlipTone } from "@/lib/dashboard/model";
import { fmtDateTime } from "@/lib/format";
import { formatAedAmount } from "@/lib/money";
import type { TaskRow } from "@/lib/tasks/model";
import { formatDate, isoWeekday, type IsoDate } from "@/lib/tax-rules/dates";

export interface FeedItem {
  id: string;
  kind: string;
  title: string;
  body: string | null;
  link: string | null;
  created_at: string;
  unread: boolean;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

function greeting(now: Date): string {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dubai", hour: "numeric", hour12: false }).format(now));
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
}

/** "Friday, 20 November 2026" */
function longDate(d: IsoDate): string {
  return `${WEEKDAYS[isoWeekday(d) - 1]}, ${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
}

/** The round white icon on each summary card. */
const CARD_ICON: Record<string, IconName> = {
  due_soon: "clock",
  with_fta: "landmark",
  client_not_responding: "userOff",
  done_unbilled: "receipt",
};

const SLIP_DOT: Record<SlipTone, string> = { red: "bg-red-solid", amber: "bg-amber-solid", blue: "bg-blue-fg", grey: "bg-grey-solid" };
const SLIP_PILL: Record<SlipTone, PillTone> = { red: "red", amber: "amber", blue: "blue", grey: "grey" };

/** The icon styles in the updates feed: done/approved, new work, documents, alerts, everything else. */
function feedIcon(kind: string): { glyph: string; className: string } {
  if (/approv|accepted|filed|paid|payment_received/.test(kind)) return { glyph: "✓", className: "bg-green-bg text-green-fg" };
  if (/repeating|recurr|created|renewal/.test(kind)) return { glyph: "↻", className: "bg-blue-bg text-blue-fg" };
  if (/document/.test(kind)) return { glyph: "↓", className: "bg-amber-bg text-amber-fg" };
  if (/overdue|not_responding|expired|deadline/.test(kind)) return { glyph: "!", className: "bg-red-bg text-red-fg" };
  if (/^rule_/.test(kind)) return { glyph: "§", className: "bg-yellow-bg text-yellow-fg" };
  if (/assigned/.test(kind)) return { glyph: "@", className: "bg-azure-soft text-azure-strong" };
  return { glyph: "→", className: "bg-soft text-ink-2" };
}

/** A white dashboard panel with a title and a small grey note on the right. */
function Panel({ title, meta, children, testId }: { title: string; meta?: ReactNode; children: ReactNode; testId?: string }) {
  return (
    <section className="rounded-card border border-line bg-card px-4 pt-3.5 pb-2.5 sm:px-5" data-testid={testId}>
      <div className="flex items-baseline justify-between gap-3 pb-3">
        <h2 className="text-[15px] font-semibold">{title}</h2>
        {meta ? <div className="text-[12.5px] text-muted">{meta}</div> : null}
      </div>
      {children}
    </section>
  );
}

function SlipRow({ s }: { s: SlipItem }) {
  // a bar only while there is still time left; "Over time" says the rest
  const pct = s.progress && s.progress.max > 0 && s.progress.value < s.progress.max ? Math.round((s.progress.value * 100) / s.progress.max) : null;
  return (
    <li className="border-t border-divider">
      <Link href={s.href} className="flex items-start gap-3 py-2.5 hover:bg-hover/70">
        <span aria-hidden className={cx("mt-[7px] size-2 shrink-0 rounded-full", SLIP_DOT[s.tone])} />
        <span className="min-w-0 flex-1">
          <span className="block text-[13.5px] leading-snug font-semibold">{s.heading}</span>
          <span className="block text-[12.5px] leading-snug text-muted">
            {s.sub}
            {s.penalty ? <span className="font-medium text-red-text"> · {s.penalty}</span> : null}
          </span>
          {pct !== null ? (
            <span className="mt-2 block h-1 w-full max-w-[220px] overflow-hidden rounded-full bg-track" role="progressbar" aria-valuenow={s.progress?.value} aria-valuemax={s.progress?.max} aria-label="Progress">
              <span className={cx("block h-full rounded-full", SLIP_DOT[s.tone])} style={{ width: `${pct}%` }} />
            </span>
          ) : null}
        </span>
        <span className="shrink-0 pt-px">
          <Pill tone={SLIP_PILL[s.tone]}>{s.badge}</Pill>
        </span>
      </Link>
    </li>
  );
}

/**
 * The dashboard screen in the approved design. Used by the real page
 * (app/(app)/dashboard) and by the preview (app/preview/dashboard), so both
 * always look the same. Without `markAllReadAction` (the preview) the button is
 * shown but disabled. Every card, number and row opens the list behind it.
 */
export function DashboardView({
  userName,
  role,
  mine,
  today,
  dashboard,
  feed,
  passwordChanged = false,
  markAllReadAction,
}: {
  userName: string;
  role: Role;
  mine: boolean;
  today: IsoDate;
  dashboard: Dashboard;
  tasks: TaskRow[];
  feed: FeedItem[];
  passwordChanged?: boolean;
  markAllReadAction?: () => Promise<void>;
}) {
  const q = mine ? "&mine=1" : "";
  const firstName = userName.trim().split(/\s+/)[0] ?? userName;
  const monthShort = MONTHS[Number(today.slice(5, 7)) - 1]?.slice(0, 3) ?? "";
  const byDay = new Map<string, Set<EventKind>>();
  for (const e of dashboard.calendar.events) byDay.set(e.date, (byDay.get(e.date) ?? new Set()).add(e.kind));
  const kindsInOrder: EventKind[] = ["government", "client", "internal", "reminder"];

  return (
    <>
      {/* header: greeting, date, whose work; search, today's date, new proposal */}
      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-[21px] leading-tight font-semibold tracking-tight">
            {greeting(new Date())}, {firstName}!
          </h1>
          <p className="mt-1 text-[13px] text-muted">
            Here&apos;s what&apos;s happening {mine ? "with your work" : "across the team"} today.
          </p>
          {role !== "staff" ? (
            <SlidingTabs
              look="dark"
              label="Whose work"
              className="mt-3"
              barTestId="scope-toggle"
              items={(
                [
                  ["everyone", "Everyone"],
                  ["mine", "My work"],
                ] as const
              ).map(([k, label]) => ({ key: k, href: `/dashboard?scope=${k}`, current: (k === "mine") === mine, label }))}
            />
          ) : null}
        </div>
        <div className="flex w-full flex-wrap items-center gap-2.5 sm:w-auto">
          <form action="/clients" method="get" role="search" className="relative w-full sm:w-[300px]">
            <label htmlFor="dash-search" className="sr-only">
              Search clients by name, TRN or licence number
            </label>
            <Icon name="search" size={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
            <input
              id="dash-search"
              name="q"
              type="search"
              placeholder="Search clients, TRNs, licence no."
              className="h-9 w-full rounded-full border border-line bg-card pr-3.5 pl-9 text-[13px] placeholder:text-muted focus:border-azure focus:outline-none"
            />
          </form>
          <Link href="/calendar" className="flex h-9 items-center gap-2 rounded-full border border-line bg-card px-3.5 text-[12.5px] font-medium text-ink-2 hover:text-ink" title={longDate(today)}>
            <Icon name="calendar" size={16} className="text-muted" />
            {formatDate(today)}
          </Link>
          <ButtonLink href="/proposals/new" variant="primary" className="h-9 rounded-full px-4 text-[13px] font-semibold">
            <Icon name="plus" size={16} />
            New proposal
          </ButtonLink>
        </div>
      </div>
      {passwordChanged ? (
        <div className="mb-4">
          <FormMessage tone="success">Your password has been changed.</FormMessage>
        </div>
      ) : null}

      <Reveal k={mine ? "mine" : "everyone"}>
      {/* four soft grey summary cards with a round icon (two a row on phones, no icon there) */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 xl:grid-cols-4">
        {dashboard.cards.map((c) => (
          <Link key={c.key} href={c.href} className="flex items-start gap-3 rounded-[14px] bg-soft p-3.5 transition-colors hover:bg-hover sm:p-4" data-testid={`card-${c.key}`}>
            <span aria-hidden className="hidden size-9 shrink-0 items-center justify-center rounded-full bg-card text-ink sm:flex">
              <Icon name={CARD_ICON[c.key] ?? "dashboard"} size={17} />
            </span>
            <span className="min-w-0">
              <span className="block text-[12.5px] text-muted">{c.label}</span>
              <span className="mt-0.5 block text-[19px] leading-tight font-bold tracking-tight tabular-nums sm:text-[21px]" data-testid="card-value"><CountUp text={c.value} /></span>
              <span className="mt-0.5 line-clamp-2 block text-[12px] leading-snug text-muted">{c.hint}</span>
            </span>
          </Link>
        ))}
      </div>

      <div className="mt-5 grid gap-4 lg:grid-cols-[1.45fr_1fr]">
        <div className="min-w-0 space-y-4">
          <Panel
            title="Don't let it slip"
            meta={
              dashboard.slip.length > 10 ? (
                <span>
                  Sorted by urgency ·{" "}
                  <Link href={`/dashboard/slip${mine ? "?scope=mine" : ""}`} className="font-medium text-azure-strong hover:underline">
                    See all {dashboard.slip.length}
                  </Link>
                </span>
              ) : (
                "Sorted by urgency"
              )
            }
          >
            {dashboard.slip.length === 0 ? (
              <div className="border-t border-divider">
                <EmptyState title="Nothing is slipping 🎉" icon="✓" />
              </div>
            ) : (
              <ul data-testid="slip-board">
                {dashboard.slip.slice(0, 10).map((s, i) => (
                  <SlipRow key={`${s.kind}-${s.href}-${i}`} s={s} />
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="Services at a glance" meta="Open tasks">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[330px] text-left text-[13.5px] sm:text-[14px]">
                <thead className="text-[13px] text-muted">
                  <tr className="border-t border-divider">
                    <th className="py-2.5 pr-3 font-normal">Service</th>
                    <th className="w-[48px] px-1 py-2.5 text-center font-normal sm:w-[84px] sm:px-2">Open</th>
                    <th className="w-[56px] px-1 py-2.5 text-center font-normal sm:w-[96px] sm:px-2">Due soon</th>
                    <th className="w-[60px] px-1 py-2.5 text-center font-normal sm:w-[84px] sm:px-2">Overdue</th>
                    <th className="w-[56px] py-2.5 pl-1 text-center font-normal sm:w-[96px] sm:pl-2">Filed ({monthShort})</th>
                  </tr>
                </thead>
                <tbody>
                  {dashboard.services.map((s) => {
                    const cell = (filter: string, n: number, className: string) => (
                      <Link className={cx("inline-block min-w-6 tabular-nums hover:underline", className)} href={`/tasks?tax=${s.tax}&filter=${filter}${q}`} data-testid={`service-${s.tax}-${filter}`}>
                        {n}
                      </Link>
                    );
                    return (
                      <tr key={s.tax} className="border-t border-divider" data-testid={`service-${s.tax}`}>
                        <td className="py-3 pr-2 font-semibold whitespace-nowrap sm:pr-3">
                          {s.name}
                          {s.tax === "EINV" ? <span className="block text-[12.5px] font-normal text-muted sm:ml-1.5 sm:inline sm:text-[13px]">payments only</span> : null}
                        </td>
                        {s.onHold ? (
                          <td colSpan={4} className="px-1 py-3 text-center sm:px-2">
                            <span className="rounded-full bg-soft px-2.5 py-0.5 text-[12.5px] font-medium text-muted">On hold</span>
                          </td>
                        ) : (
                          <>
                            <td className="px-1 py-3 text-center sm:px-2">{cell("open", s.open, "text-ink")}</td>
                            <td className="px-1 py-3 text-center sm:px-2">{cell("due_soon", s.dueSoon, s.dueSoon > 0 ? "text-amber-text" : "text-ink")}</td>
                            <td className="px-1 py-3 text-center sm:px-2">{cell("overdue", s.overdue, s.overdue > 0 ? "text-red-text" : "text-ink")}</td>
                            <td className="py-3 pl-1 text-center sm:pl-2">
                              {s.tax === "EINV" ? (
                                <span className="text-muted" title="FinApt doesn't file e-invoicing; it only tracks what the provider owes.">
                                  —
                                </span>
                              ) : (
                                cell("filed_this_month", s.filedThisMonth, s.filedThisMonth > 0 ? "text-green-text" : "text-ink")
                              )}
                            </td>
                          </>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Panel>
        </div>

        <div className="min-w-0 space-y-4">
          <Panel
            title="Updates"
            meta={
              feed.some((n) => n.unread) ? (
                markAllReadAction ? (
                  <form action={markAllReadAction}>
                    <Button type="submit" variant="ghost" className="h-6 px-1.5 text-[13px] font-normal text-muted">
                      Mark all read
                    </Button>
                  </form>
                ) : (
                  <Button type="button" variant="ghost" className="h-6 px-1.5 text-[13px] font-normal text-muted" disabled title="Read-only">
                    Mark all read
                  </Button>
                )
              ) : (
                "Latest"
              )
            }
          >
            {feed.length === 0 ? (
              <div className="border-t border-divider">
                <EmptyState title="No updates yet" />
              </div>
            ) : (
              <ul className="max-h-[316px] overflow-y-auto">
                {feed.map((n) => {
                  const icon = feedIcon(n.kind);
                  const inner = (
                    <>
                      <span aria-hidden className={cx("flex size-8 shrink-0 items-center justify-center rounded-full text-[13px] font-bold", icon.className)}>
                        {icon.glyph}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[14px] leading-snug font-semibold">{n.title}</span>
                        <span className="block text-[13px] leading-snug text-muted">
                          {n.body ? `${n.body} · ` : ""}
                          {fmtDateTime(n.created_at)}
                        </span>
                      </span>
                      {n.unread ? (
                        <span className="mt-2 size-1.5 shrink-0 rounded-full bg-azure">
                          <span className="sr-only">Unread</span>
                        </span>
                      ) : null}
                    </>
                  );
                  return (
                    <li key={n.id} className="border-t border-divider">
                      {n.link ? (
                        <Link href={n.link} className="flex items-start gap-3 py-2.5 hover:bg-hover/70">
                          {inner}
                        </Link>
                      ) : (
                        <div className="flex items-start gap-3 py-2.5">{inner}</div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>

          <Panel title="Money" meta="This month">
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {(
                [
                  ["Invoiced", dashboard.money.invoiced, `/payments?filter=issued_this_month${q}`, "text-ink"],
                  ["Received", dashboard.money.received, `/payments?filter=paid_this_month${q}`, "text-ink"],
                  ["Outstanding", dashboard.money.outstanding, `/payments?filter=outstanding${q}`, dashboard.money.outstanding > 0 ? "text-red-text" : "text-ink"],
                  ["Not billed", dashboard.money.doneNotBilled, `/tasks?filter=done_unbilled${q}`, "text-ink"],
                ] as const
              ).map(([label, fils, href, colour]) => (
                <Link key={label} href={href} className="rounded-[12px] bg-soft px-3 py-3 hover:bg-hover" data-testid={`dash-money-${label.toLowerCase().replace(/ /g, "-")}`}>
                  <p className="text-[13px] text-muted">{label}</p>
                  <p className={cx("mt-1.5 text-[17px] leading-tight font-bold tabular-nums", colour)} data-testid="money-value"><CountUp text={formatAedAmount(fils)} /></p>
                </Link>
              ))}
            </div>
            <p className="mt-3 text-[13px] text-muted">All amounts in AED</p>
          </Panel>

          <Panel
            title={`${MONTHS[Number(today.slice(5, 7)) - 1]} ${today.slice(0, 4)}`}
            meta={
              <span>
                {(["month", "week", "list"] as const).map((v, i) => (
                  <span key={v}>
                    {i > 0 ? " · " : ""}
                    <Link href={`/calendar?view=${v}&date=${today}`} className="hover:text-ink hover:underline">
                      {v.charAt(0).toUpperCase() + v.slice(1)}
                    </Link>
                  </span>
                ))}
              </span>
            }
            testId="mini-calendar"
          >
            <div className="grid grid-cols-7 text-center text-[13px]">
              {WEEKDAYS.map((w) => (
                <span key={w} className="pb-2 text-muted">
                  {w.slice(0, 3)}
                </span>
              ))}
              {dashboard.calendar.weeks.flat().map((day) => {
                const inMonth = day.slice(0, 7) === today.slice(0, 7);
                const isToday = day === today;
                const kinds = kindsInOrder.filter((k) => byDay.get(day)?.has(k));
                return (
                  <Link
                    key={day}
                    href={`/calendar?view=week&date=${day}`}
                    aria-label={`${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1]}${isToday ? " (today)" : ""}${kinds.length ? `: ${kinds.map((k) => EVENT_KIND[k].label).join(", ")}` : ""}`}
                    className="group flex h-[44px] flex-col items-center justify-center tabular-nums"
                  >
                    <span
                      className={cx(
                        "flex size-[30px] items-center justify-center rounded-full leading-none",
                        isToday ? "bg-ink font-semibold text-on-ink" : inMonth ? "text-ink group-hover:bg-hover" : "text-ghost group-hover:bg-hover",
                      )}
                    >
                      {Number(day.slice(8, 10))}
                    </span>
                    <span className="mt-0.5 flex h-1 gap-0.5">
                      {kinds.slice(0, 3).map((k) => (
                        <span key={k} className={cx("size-1 rounded-full", EVENT_KIND[k].dot)} />
                      ))}
                    </span>
                  </Link>
                );
              })}
            </div>
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-muted">
              {(["government", "client", "internal"] as const).map((k) => (
                <span key={k} className="flex items-center gap-1.5">
                  <span aria-hidden className={cx("size-2 rounded-full", EVENT_KIND[k].dot)} />
                  {EVENT_KIND[k].label}
                </span>
              ))}
            </div>
          </Panel>
        </div>
      </div>
      </Reveal>
    </>
  );
}

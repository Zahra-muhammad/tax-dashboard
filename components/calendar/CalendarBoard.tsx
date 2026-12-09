"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { EVENT_KIND } from "@/components/calendar/kinds";
import { cx } from "@/components/ui/basics";
import { Icon, type IconName } from "@/components/ui/icons";
import { DONE_LABEL, dayLabel, type CalendarEvent, type DoneEvent, type EventKind } from "@/lib/calendar";
import { daysBetween, isoWeekday, type IsoDate } from "@/lib/tax-rules/dates";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const KINDS = Object.keys(EVENT_KIND) as EventKind[];
type Filter = EventKind | "done";
type Tab = "all" | "done";
type Tone = "red" | "amber" | "blue" | "grey" | "green";

/** One card in the events list: something on the calendar, or something finished. */
type Item = { type: "event"; e: CalendarEvent } | { type: "done"; e: DoneEvent };

const TONE: Record<Tone, string> = {
  red: "bg-red-bg text-red-fg",
  amber: "bg-amber-bg text-amber-fg",
  blue: "bg-blue-bg text-blue-fg",
  grey: "bg-grey-bg text-grey-fg",
  green: "bg-green-bg text-green-fg",
};

/** The little status tag on a card, in plain words. */
function statusOf(it: Item, today: IsoDate): { text: string; tone: Tone } {
  if (it.type === "done") return { text: DONE_LABEL[it.e.kind], tone: "green" };
  const e = it.e;
  const when = e.date < today ? "past" : e.date === today ? "today" : "future";
  switch (e.source) {
    case "task":
    case "fta":
      return when === "past" ? { text: "Overdue", tone: "red" } : when === "today" ? { text: "Due today", tone: "amber" } : { text: "Upcoming", tone: "blue" };
    case "invoice":
      return when === "past" ? { text: "Overdue", tone: "red" } : when === "today" ? { text: "Due today", tone: "amber" } : { text: "Due", tone: "grey" };
    case "expiry":
      return when === "past" ? { text: "Expired", tone: "red" } : when === "today" ? { text: "Expires today", tone: "amber" } : { text: "Expiring", tone: "blue" };
    case "target":
      return when === "past" ? { text: "Past target", tone: "amber" } : { text: "Target", tone: "grey" };
    case "sent":
      return { text: "Sent", tone: "grey" };
  }
}

/** Open work whose date has passed: a missed deadline, an FTA query not answered, an unpaid invoice past its due date. */
const isOverdue = (e: CalendarEvent, today: IsoDate) => (e.source === "task" || e.source === "fta" || e.source === "invoice") && e.date < today;

type SectionKey = "overdue" | "upcoming" | "done" | "earlier";

export function CalendarBoard({
  view,
  today,
  anchor,
  weeks,
  events,
  overdue,
  done,
  rangeLabel,
  nav,
}: {
  view: "month" | "week" | "list";
  today: IsoDate;
  anchor: IsoDate;
  weeks: IsoDate[][];
  events: CalendarEvent[];
  /** every open deadline and invoice whose date has passed, from any date (not only the dates on screen) */
  overdue: CalendarEvent[];
  done: DoneEvent[];
  rangeLabel: string;
  nav: { prev: string; today: string; next: string };
}) {
  const [hidden, setHidden] = useState<Set<Filter>>(() => new Set());
  const [picked, setPicked] = useState<IsoDate | null>(null);
  const [tab, setTab] = useState<Tab>("all");
  const [expanded, setExpanded] = useState<Set<SectionKey>>(() => new Set());
  const listRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const daysRef = useRef<HTMLDivElement>(null);
  // Big screens: the month fills the panel, so each day square shows as many events
  // as fit (measured), then "+N more". Smaller screens: 3 and "+N more" (null).
  const [room, setRoom] = useState<number | null>(null);
  useEffect(() => {
    const grid = daysRef.current;
    if (!grid) return;
    const wide = window.matchMedia("(min-width: 1280px)");
    const measure = () => {
      const tile = grid.firstElementChild as HTMLElement | null;
      // the date row and the padding take 36px; an event line 20px (18px + the gap)
      setRoom(wide.matches && tile ? Math.max(0, Math.min(5, Math.floor((tile.clientHeight - 36) / 20))) : null);
    };
    const ro = new ResizeObserver(measure);
    ro.observe(grid);
    wide.addEventListener("change", measure);
    return () => {
      ro.disconnect();
      wide.removeEventListener("change", measure);
    };
  }, [view]);

  // a picked day only counts while it's on screen (moving to another month clears it)
  const onScreen = useMemo(() => new Set(view === "list" ? [] : weeks.flat()), [view, weeks]);
  const selected = picked && onScreen.has(picked) ? picked : null;

  const shownEvents = useMemo(() => events.filter((e) => !hidden.has(e.kind)), [events, hidden]);
  const shownOverdue = useMemo(() => overdue.filter((e) => !hidden.has(e.kind)), [overdue, hidden]);
  const shownDone = useMemo(() => (hidden.has("done") ? [] : done), [done, hidden]);
  const eventsByDay = useMemo(() => groupBy(shownEvents), [shownEvents]);
  const doneByDay = useMemo(() => groupBy(shownDone), [shownDone]);

  // the events list, in sections, for the picked day or the whole view
  const inPanel = (d: IsoDate) => !selected || d === selected;
  const sections: Record<SectionKey, Item[]> = {
    // oldest first: the longest overdue on top
    overdue: shownOverdue.filter((e) => inPanel(e.date)).map((e) => ({ type: "event", e })),
    upcoming: shownEvents.filter((e) => inPanel(e.date) && e.date >= today).map((e) => ({ type: "event", e })),
    // newest first
    done: shownDone
      .filter((d) => inPanel(d.date))
      .map((e): Item => ({ type: "done", e }))
      .reverse(),
    // other things that have passed: reminders sent, documents expired, targets passed
    earlier: shownEvents
      .filter((e) => inPanel(e.date) && e.date < today && !isOverdue(e, today))
      .map((e): Item => ({ type: "event", e }))
      .reverse(),
  };
  const allCount = sections.overdue.length + sections.upcoming.length + sections.done.length + sections.earlier.length;
  const scope = view === "month" ? "month" : view === "week" ? "week" : "period";

  // a new list starts at the top
  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = 0;
  }, [tab, selected, anchor, view]);

  const toggle = (f: Filter) =>
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(f)) next.delete(f);
      else next.add(f);
      return next;
    });
  const expand = (k: SectionKey) => setExpanded((prev) => new Set(prev).add(k));
  const pick = (d: IsoDate, then?: Tab) => {
    setPicked((cur) => (cur === d && !then ? null : d));
    if (then) setTab(then);
    // on smaller screens the list is under the calendar: bring it into view
    if (window.matchMedia("(max-width: 1279px)").matches) panelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const counts = new Map<Filter, number>([...KINDS.map((k) => [k, events.filter((e) => e.kind === k).length] as const), ["done", done.length]]);
  const legend = <Legend counts={counts} hidden={hidden} toggle={toggle} />;
  const grid = cx("grid gap-2", view === "list" && "xl:grid-cols-2");

  /** A few cards, then "Show N more". */
  const cards = (key: SectionKey, list: Item[], limit: number, late = false) => {
    const open = expanded.has(key) || list.length <= limit + 1;
    const shown = open ? list : list.slice(0, limit);
    return (
      <>
        <ul className={grid}>
          {shown.map((it, i) => (
            <li key={it.type === "done" ? it.e.id : `${i}${it.e.href}${it.e.title}${it.e.date}`}>
              <EventCard it={it} today={today} late={late} />
            </li>
          ))}
        </ul>
        {!open ? (
          <button
            type="button"
            onClick={() => expand(key)}
            className={cx("mt-2 w-full rounded-[10px] py-2 text-[12.5px] font-medium transition-colors", late ? "text-red-fg hover:bg-red-bg" : "text-muted hover:bg-soft hover:text-ink")}
          >
            Show {list.length - limit} more
          </button>
        ) : null}
      </>
    );
  };

  const nothingAtAll = tab === "all" ? allCount === 0 : sections.done.length === 0;
  // no "Upcoming" for a day, week or month that is already over
  const viewEnd = weeks.flat().at(-1) ?? today;
  const showUpcoming = selected ? selected >= today : view === "list" || viewEnd >= today;

  const panel = (
    <section ref={panelRef} aria-label="Events" data-testid="calendar-side" className="flex h-full min-h-0 flex-1 scroll-mt-4 flex-col">
      <div className="flex flex-wrap items-start justify-between gap-3 px-4 pt-4 pb-3">
        <div className="min-w-0">
          <h2 className="text-[15px] leading-tight font-semibold tracking-tight" data-testid="calendar-side-title">
            {selected ? dayLabel(selected, today) : view === "list" ? rangeLabel : "Your events"}
          </h2>
          {selected ? (
            <button type="button" onClick={() => setPicked(null)} className="mt-1 text-[12.5px] font-medium text-azure-strong hover:underline">
              Show the whole {scope}
            </button>
          ) : (
            <p className="mt-1 text-[12.5px] text-muted">{view === "list" ? "Deadlines, reminders and finished work" : `All of ${rangeLabel}`}</p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {view === "list" ? <NavButtons nav={nav} /> : null}
          <Segmented
            label="Which events"
            size="sm"
            options={[
              { key: "all", text: "All", count: allCount },
              { key: "done", text: "Done", count: sections.done.length },
            ]}
            value={tab}
            onChange={(k) => setTab(k as Tab)}
          />
        </div>
      </div>
      {view === "list" ? <div className="px-4 pb-3">{legend}</div> : null}
      {/* scrolls without a visible scroll bar; a soft fade at the bottom shows there's more */}
      <div className="relative min-h-0 flex-1">
        <div ref={listRef} role="tabpanel" className="h-full space-y-4 overflow-y-auto px-4 pb-5 [scrollbar-width:none] xl:pb-10 [&::-webkit-scrollbar]:hidden">
          {nothingAtAll ? (
            <div className="flex flex-col items-center rounded-[14px] border border-dashed border-line-strong px-6 py-10 text-center">
              <span aria-hidden className="mb-2.5 flex size-10 items-center justify-center rounded-full bg-soft text-muted">
                <Icon name={tab === "done" ? "check" : "calendar"} size={18} />
              </span>
              <p className="text-[14px] font-medium">{tab === "done" ? "Nothing done yet" : "Nothing here"}</p>
              <p className="mt-1 max-w-[260px] text-[12.5px] text-muted">
                {tab === "done"
                  ? `Filed returns, finished work and payments received ${selected ? "on this day" : `this ${scope}`} show here.`
                  : selected
                    ? "No deadlines or reminders on this day."
                    : hidden.size
                      ? "Some kinds are switched off."
                      : `No deadlines or reminders this ${scope}.`}
              </p>
            </div>
          ) : tab === "done" ? (
            cards("done", sections.done, Number.POSITIVE_INFINITY)
          ) : (
            <>
              {sections.overdue.length ? (
                <section data-testid="section-overdue" aria-label="Overdue" className="rounded-[16px] bg-red-bg/60 p-2.5 ring-1 ring-red-bg">
                  <SectionHeading icon="alert" iconClass="bg-red-solid text-white" title="Overdue" count={sections.overdue.length} hint={selected ? "Still open" : "Still open, from any date"} titleClass="text-red-fg" />
                  {cards("overdue", sections.overdue, 3, true)}
                </section>
              ) : null}
              {showUpcoming ? (
                <section data-testid="section-upcoming" aria-label="Upcoming">
                  <SectionHeading icon="calendar" iconClass="bg-blue-bg text-blue-fg" title="Upcoming" count={sections.upcoming.length} hint={selected ? undefined : `Today and later this ${scope}`} />
                  {sections.upcoming.length ? (
                    cards("upcoming", sections.upcoming, Number.POSITIVE_INFINITY)
                  ) : (
                    <p className="rounded-[12px] border border-dashed border-line-strong px-3 py-3 text-center text-[12.5px] text-muted">Nothing coming up{selected ? " on this day" : ` this ${scope}`}.</p>
                  )}
                </section>
              ) : null}
              {sections.done.length ? (
                <section data-testid="section-done" aria-label="Done">
                  <SectionHeading icon="check" iconClass="bg-green-bg text-green-fg" title="Done" count={sections.done.length} hint="Newest first" />
                  {cards("done", sections.done, 3)}
                </section>
              ) : null}
              {sections.earlier.length ? (
                <section data-testid="section-earlier" aria-label="Earlier">
                  <SectionHeading icon="history" iconClass="bg-grey-bg text-grey-fg" title="Earlier" count={sections.earlier.length} hint="Reminders sent, documents expired, targets passed" />
                  {cards("earlier", sections.earlier, 3)}
                </section>
              ) : null}
            </>
          )}
        </div>
        {view !== "list" ? (
          <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 hidden h-10 rounded-b-[18px] bg-linear-to-t from-card to-transparent xl:block" />
        ) : null}
      </div>
    </section>
  );

  if (view === "list") return <Frame>{panel}</Frame>;

  const todayInView = onScreen.has(today);
  const header = (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-[17px] font-semibold tracking-tight" data-testid="calendar-title">
        {view === "month" ? (
          <>
            {MONTHS[Number(anchor.slice(5, 7)) - 1]} <span className="font-medium text-faint">{anchor.slice(0, 4)}</span>
          </>
        ) : (
          rangeLabel
        )}
      </h2>
      <NavButtons nav={nav} />
    </div>
  );

  return (
    <Frame>
      <div className="grid xl:min-h-0 xl:flex-1 xl:grid-cols-[minmax(0,1fr)_340px] xl:grid-rows-[minmax(0,1fr)] 2xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex min-w-0 flex-col p-4">
          {header}
          {view === "month" ? (
            <>
              <div className="grid grid-cols-7 gap-1.5">
                {WEEKDAYS.map((d, i) => (
                  <div
                    key={d}
                    className={cx(
                      "rounded-[8px] py-0.5 text-center text-[10.5px] font-semibold tracking-wide uppercase",
                      todayInView && isoWeekday(today) === i + 1 ? "bg-line-strong/70 text-ink" : "bg-soft text-muted",
                    )}
                  >
                    <span className="sm:hidden">{d.slice(0, 1)}</span>
                    <span className="hidden sm:inline">{d}</span>
                  </div>
                ))}
              </div>
              <div ref={daysRef} className="mt-1.5 grid min-h-0 flex-1 grid-cols-7 gap-1.5" style={{ gridTemplateRows: `repeat(${weeks.length}, minmax(0, 1fr))` }}>
                {weeks.flat().map((day) => (
                  <DayTile
                    key={day}
                    room={room}
                    day={day}
                    today={today}
                    selected={day === selected}
                    outside={day.slice(0, 7) !== anchor.slice(0, 7)}
                    events={eventsByDay.get(day) ?? []}
                    done={doneByDay.get(day) ?? []}
                    onPick={() => pick(day)}
                  />
                ))}
              </div>
            </>
          ) : (
            <div className="min-h-0 flex-1 space-y-1.5 [scrollbar-width:none] xl:overflow-y-auto [&::-webkit-scrollbar]:hidden">
              {(weeks[0] ?? []).map((day) => (
                <WeekRow
                  key={day}
                  day={day}
                  today={today}
                  selected={day === selected}
                  events={eventsByDay.get(day) ?? []}
                  done={doneByDay.get(day) ?? []}
                  onPick={(then) => pick(day, then)}
                />
              ))}
            </div>
          )}
          <div className="mt-3">{legend}</div>
        </div>
        <div className="relative border-t border-line xl:border-t-0 xl:border-l">
          <div className="xl:absolute xl:inset-0">{panel}</div>
        </div>
      </div>
    </Frame>
  );
}

/** The soft grey frame around a white card, as in the design. */
function Frame({ children }: { children: ReactNode }) {
  return (
    // big screens: fills what's left of the panel, so the whole month is seen without scrolling
    <div data-fill className="rounded-[22px] bg-soft p-1.5 xl:flex xl:min-h-[520px] xl:flex-1 xl:basis-0 xl:flex-col">
      <div className="overflow-hidden rounded-[18px] border border-line bg-card shadow-[0_1px_2px_rgba(22,24,29,0.04)] xl:flex xl:min-h-0 xl:flex-1 xl:flex-col">{children}</div>
    </div>
  );
}

function NavButtons({ nav }: { nav: { prev: string; today: string; next: string } }) {
  const round = "flex size-8 items-center justify-center rounded-full border border-line bg-card text-[15px] text-ink-2 hover:bg-hover hover:text-ink";
  return (
    <div className="flex items-center gap-1.5">
      <Link href={nav.prev} aria-label="Previous" className={round}>
        <span aria-hidden>‹</span>
      </Link>
      <Link href={nav.today} className="flex h-8 items-center rounded-full border border-line bg-card px-3 text-[12.5px] font-medium text-ink-2 hover:bg-hover hover:text-ink">
        Today
      </Link>
      <Link href={nav.next} aria-label="Next" className={round}>
        <span aria-hidden>›</span>
      </Link>
    </div>
  );
}

/**
 * A month day: a soft rounded square with the date and its first few events.
 * When the square is too narrow for words (a phone), it shows a dot per kind
 * instead: the square measures itself (a CSS container query).
 */
function DayTile({
  room,
  day,
  today,
  selected,
  outside,
  events,
  done,
  onPick,
}: {
  /** event lines that fit (big screens, measured); null = 3 and "+N more" */
  room: number | null;
  day: IsoDate;
  today: IsoDate;
  selected: boolean;
  outside: boolean;
  events: CalendarEvent[];
  done: DoneEvent[];
  onPick: () => void;
}) {
  const isToday = day === today;
  const kinds = KINDS.filter((k) => events.some((e) => e.kind === k));
  // with a measured room, the "+N more" line takes one of the lines
  const max = room === null ? 3 : events.length <= room ? room : Math.max(room - 1, 0);
  const label = `${dayLabel(day, today)}: ${events.length} ${events.length === 1 ? "item" : "items"}${done.length ? `, ${done.length} done` : ""}`;
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={selected}
      title={label}
      onClick={onPick}
      className={cx(
        "@container flex min-w-0 flex-col overflow-hidden rounded-[12px] p-1 text-left tabular-nums transition-colors sm:p-1.5 xl:min-h-0",
        isToday ? "bg-ink text-white" : outside ? "bg-soft/50 text-ghost hover:bg-hover" : "bg-soft text-ink hover:bg-hover",
        selected && (isToday ? "ring-2 ring-azure ring-offset-2" : "bg-azure-soft text-azure-strong ring-2 ring-azure ring-inset"),
      )}
    >
      {/* short when it only has dots, taller when it lists events */}
      <span className="flex w-full flex-col max-xl:min-h-[44px] max-xl:@min-[72px]:min-h-[86px]">
        <span className="flex w-full items-center justify-center gap-1 @min-[72px]:justify-between">
          <span className={cx("px-1 text-[12.5px] leading-6 font-semibold", !isToday && !selected && !outside && "text-ink-2")}>{Number(day.slice(8, 10))}</span>
          {done.length ? (
            <span className={cx("hidden items-center gap-0.5 rounded-full px-1.5 text-[10.5px] leading-[18px] font-semibold @min-[72px]:inline-flex", isToday ? "bg-white/15 text-white" : "bg-green-bg text-green-fg")}>
              <Icon name="check" size={9} />
              {done.length}
            </span>
          ) : null}
        </span>

        {/* narrow: a dot per kind */}
        <span aria-hidden className="mt-1 flex h-1.5 justify-center gap-[3px] @min-[72px]:hidden">
          {kinds.map((k) => (
            <span key={k} className={cx("size-1.5 rounded-full", EVENT_KIND[k].dot)} />
          ))}
          {done.length ? <span className="size-1.5 rounded-full bg-green-text" /> : null}
        </span>

        {/* wide enough: the events themselves */}
        <span aria-hidden className="mt-0.5 hidden min-w-0 flex-col gap-[2px] @min-[72px]:flex">
          {events.slice(0, max).map((e, i) => {
            const late = isOverdue(e, today);
            return (
              <span
                key={`${i}${e.href}${e.title}`}
                className={cx(
                  "block min-w-0 truncate rounded-[5px] px-1.5 py-[2px] text-[10.5px] leading-[14px]",
                  isToday ? "bg-white/15 text-white" : outside ? "bg-card/60 text-faint" : EVENT_KIND[e.kind].chip,
                  late ? "font-bold" : "font-medium",
                )}
              >
                {late && !isToday ? "! " : ""}
                {e.what}
              </span>
            );
          })}
          {events.length > max ? <span className={cx("px-1.5 text-[10.5px] leading-[18px] font-semibold", isToday ? "text-white/70" : "text-muted")}>+{events.length - max} more</span> : null}
        </span>
      </span>
    </button>
  );
}

/** A week day: a row with the date tile on the left and the day's events beside it. */
function WeekRow({
  day,
  today,
  selected,
  events,
  done,
  onPick,
}: {
  day: IsoDate;
  today: IsoDate;
  selected: boolean;
  events: CalendarEvent[];
  done: DoneEvent[];
  onPick: (then?: Tab) => void;
}) {
  const isToday = day === today;
  const label = `${dayLabel(day, today)}: ${events.length} ${events.length === 1 ? "item" : "items"}${done.length ? `, ${done.length} done` : ""}`;
  const max = 6;
  return (
    <div className={cx("flex items-stretch gap-3 rounded-[14px] p-1.5 transition-colors", selected ? "bg-azure-soft/70 ring-2 ring-azure ring-inset" : "hover:bg-soft/60")}>
      <button
        type="button"
        aria-label={label}
        aria-pressed={selected}
        onClick={() => onPick()}
        className={cx(
          "flex h-14 w-14 shrink-0 flex-col items-center justify-center self-start rounded-[12px] tabular-nums transition-colors",
          isToday ? "bg-ink text-white" : "bg-soft text-ink hover:bg-hover",
        )}
      >
        <span className="text-[18px] leading-none font-semibold">{Number(day.slice(8, 10))}</span>
        <span className={cx("mt-1 text-[10.5px] font-semibold tracking-wide uppercase", isToday ? "text-white/70" : "text-muted")}>{WEEKDAYS[isoWeekday(day) - 1]}</span>
      </button>
      <div className="flex min-h-14 min-w-0 flex-1 flex-wrap content-center items-center gap-1.5 py-1">
        {events.length === 0 && done.length === 0 ? <span className="text-[12.5px] text-faint">Nothing on this day</span> : null}
        {events.slice(0, max).map((e, i) => (
          <Link
            key={`${i}${e.href}${e.title}`}
            href={e.href}
            title={e.title}
            className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-line bg-card px-2.5 py-1 text-[12px] hover:border-line-strong hover:bg-hover"
          >
            <span aria-hidden className={cx("size-1.5 shrink-0 rounded-full", EVENT_KIND[e.kind].dot)} />
            <span className={cx("truncate font-semibold", isOverdue(e, today) ? "text-red-text" : "text-ink")}>{e.what}</span>
            {e.who ? <span className="hidden max-w-[180px] truncate text-muted sm:inline">{e.who}</span> : null}
          </Link>
        ))}
        {events.length > max ? (
          <button type="button" onClick={() => onPick("all")} className="rounded-full px-2 py-1 text-[12px] font-medium text-muted hover:bg-hover hover:text-ink">
            +{events.length - max} more
          </button>
        ) : null}
        {done.length ? (
          <button
            type="button"
            onClick={() => onPick("done")}
            className="inline-flex items-center gap-1 rounded-full bg-green-bg px-2.5 py-1 text-[12px] font-semibold text-green-fg hover:brightness-95"
          >
            <Icon name="check" size={11} />
            {done.length} done
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** The heading of a section in the events list: a round icon, the name, how many, and a hint. */
function SectionHeading({ icon, iconClass, title, count, hint, titleClass }: { icon: IconName; iconClass: string; title: string; count: number; hint?: string; titleClass?: string }) {
  return (
    <div className="mb-2 flex items-center gap-2 px-0.5">
      <span aria-hidden className={cx("flex size-5 shrink-0 items-center justify-center rounded-full", iconClass)}>
        <Icon name={icon} size={11} />
      </span>
      <h3 className={cx("text-[13px] font-semibold", titleClass ?? "text-ink")}>{title}</h3>
      <span className="rounded-full bg-card px-2 py-px text-[11.5px] font-semibold text-ink-2 tabular-nums shadow-[0_0_0_1px_var(--color-line)]">{count}</span>
      {hint ? <span className="ml-auto truncate pl-2 text-[11.5px] text-muted">{hint}</span> : null}
    </div>
  );
}

/** A card in the events list: the date on the left, what it is, a status tag and who it's for. */
function EventCard({ it, today, late = false }: { it: Item; today: IsoDate; late?: boolean }) {
  const d = it.e.date;
  const daysLate = daysBetween(d, today);
  const status = late ? { text: `${daysLate} ${daysLate === 1 ? "day" : "days"} overdue`, tone: "red" as const } : statusOf(it, today);
  const isToday = d === today;
  return (
    <Link
      href={it.e.href}
      data-testid={it.type === "done" ? "done-row" : "event-row"}
      className="flex items-stretch gap-2.5 rounded-[12px] border border-line bg-card p-2 transition-colors hover:border-line-strong hover:bg-hover"
    >
      <span className="flex w-10 shrink-0 flex-col items-center justify-center border-r border-line pr-2 text-center">
        <span className={cx("text-[16px] leading-none font-semibold tabular-nums", late ? "text-red-text" : d < today && it.type === "event" && "text-muted")}>{Number(d.slice(8, 10))}</span>
        <span className={cx("mt-1 text-[10px] font-semibold tracking-wide uppercase", late ? "text-red-text" : isToday ? "text-azure-strong" : "text-muted")}>
          {/* an overdue date can be in an earlier month, so it shows the month */}
          {late ? MONTHS[Number(d.slice(5, 7)) - 1]?.slice(0, 3) : isToday ? "Today" : WEEKDAYS[isoWeekday(d) - 1]}
        </span>
      </span>
      <span className="min-w-0 flex-1 py-0.5">
        <span className="flex items-center gap-1.5">
          {it.type === "done" ? (
            <span aria-hidden className="flex size-4 shrink-0 items-center justify-center rounded-full bg-green-bg text-green-fg">
              <Icon name="check" size={10} />
            </span>
          ) : (
            <span aria-hidden className={cx("size-2 shrink-0 rounded-full", EVENT_KIND[it.e.kind].dot)} />
          )}
          <span className="truncate text-[13px] font-semibold text-ink">{it.e.what}</span>
        </span>
        <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-muted">
          <span className={cx("rounded-[6px] px-1.5 py-px text-[10.5px] font-semibold", TONE[status.tone])}>{status.text}</span>
          {it.e.who ? (
            <span className="flex min-w-0 items-center gap-1">
              <Icon name="clients" size={12} className="shrink-0" />
              <span className="truncate">{it.e.who}</span>
            </span>
          ) : null}
          {it.type === "done" && it.e.note ? <span className={it.e.late ? "font-medium text-red-text" : ""}>{it.e.note}</span> : null}
          {it.type === "event" ? <span className="sr-only">{EVENT_KIND[it.e.kind].label}</span> : null}
        </span>
      </span>
    </Link>
  );
}

/** The colour key, which also switches each kind on and off. */
function Legend({ counts, hidden, toggle }: { counts: Map<Filter, number>; hidden: Set<Filter>; toggle: (f: Filter) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-x-1 gap-y-1" role="group" aria-label="Show on the calendar">
      {[...KINDS, "done" as const].map((f) => {
        const on = !hidden.has(f);
        return (
          <button
            key={f}
            type="button"
            aria-pressed={on}
            onClick={() => toggle(f)}
            title={on ? "Click to hide" : "Click to show"}
            className={cx("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12.5px] transition-colors hover:bg-soft", on ? "text-ink-2" : "text-faint line-through")}
          >
            <span aria-hidden className={cx("size-2 rounded-full", !on ? "bg-ghost" : f === "done" ? "bg-green-text" : EVENT_KIND[f].dot)} />
            {f === "done" ? "Done" : EVENT_KIND[f].label} <span className={on ? "text-faint" : ""}>{counts.get(f) ?? 0}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Pill tabs with a white selected pill, as in the design. */
function Segmented({
  label,
  options,
  value,
  onChange,
  size = "md",
}: {
  label: string;
  options: { key: string; text: string; count?: number }[];
  value: string;
  onChange: (key: string) => void;
  size?: "sm" | "md";
}) {
  return (
    <div role="tablist" aria-label={label} className="inline-flex shrink-0 rounded-full bg-soft p-1">
      {options.map((o) => {
        const on = o.key === value;
        return (
          <button
            key={o.key}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(o.key)}
            className={cx(
              "flex items-center gap-1.5 rounded-full font-medium transition-colors",
              size === "sm" ? "px-3 py-1 text-[12.5px]" : "px-4 py-1.5 text-[13px]",
              on ? "bg-card text-ink shadow-[0_1px_3px_rgba(22,24,29,0.1)]" : "text-muted hover:text-ink",
            )}
          >
            {o.text}
            {o.count !== undefined ? <span className={cx("tabular-nums", on ? "text-muted" : "text-faint")}>{o.count}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

function groupBy<T extends { date: IsoDate }>(list: T[]): Map<IsoDate, T[]> {
  const map = new Map<IsoDate, T[]>();
  for (const e of list) map.set(e.date, [...(map.get(e.date) ?? []), e]);
  return map;
}

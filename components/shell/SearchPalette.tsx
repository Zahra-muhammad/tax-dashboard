"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState, useLayoutEffect } from "react";
import { cx } from "@/components/ui/basics";
import { gsap, reducedMotion } from "@/components/motion/gsap";
import { startNavProgress } from "@/components/motion/NavProgress";
import { Icon, type IconName } from "@/components/ui/icons";
import { matchPages, MIN_QUERY, type HitKind, type PageEntry, type SearchGroup, type SearchHit } from "@/lib/search/query";

const KIND_ICON: Record<HitKind, IconName> = {
  page: "arrowRight",
  date: "calendar",
  client: "clients",
  contact: "phone",
  task: "work",
  service: "layers",
  proposal: "proposals",
  invoice: "receipt",
  document: "file",
  rule: "landmark",
  person: "team",
};

/** a few pages to start from, before anything is typed */
const START = ["/clients/new", "/tasks/new", "/proposals/new", "/calendar", "/calculator"];

const SEARCH_DOWN = "Search isn't working right now. Please try again.";

interface Props {
  onClose: () => void;
  pages: PageEntry[];
  /** preview mode has no database behind the search: pages only */
  pagesOnly?: boolean;
}

/**
 * "Search anything" (user, 9 Dec 2026): one box for clients (name, TRN, licence),
 * contacts, tasks, services, proposals, invoices, documents, dates ("16 Dec",
 * "March", "today") and pages; the Admin and the Head also find tax rules and the
 * team. Opened from the menu, with "/" or Ctrl+K; shown only while open, so it
 * starts empty each time. ↑↓ to move, Enter to open, Esc to close.
 */
export function SearchPalette({ onClose, pages, pagesOnly }: Props) {
  const router = useRouter();
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<{ q: string; groups: SearchGroup[] } | null>(null);
  const [failed, setFailed] = useState<{ q: string; message: string } | null>(null);
  const [active, setActive] = useState(0);

  // it opens with a quick drop-in (none with "reduce motion")
  const backdropRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (reducedMotion() || !panelRef.current || !backdropRef.current) return;
    gsap.fromTo(backdropRef.current, { opacity: 0 }, { opacity: 1, duration: 0.18 });
    gsap.fromTo(panelRef.current, { opacity: 0, y: -12, scale: 0.98 }, { opacity: 1, y: 0, scale: 1, duration: 0.24, clearProps: "transform" });
  }, []);

  // focus the box; give focus back to whatever had it when the search closes
  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    inputRef.current?.focus();
    return () => before?.focus();
  }, []);

  // ask the database a moment after typing stops; an older answer never replaces a newer one
  const term = q.trim();
  const asks = !pagesOnly && term.length >= MIN_QUERY;
  useEffect(() => {
    if (!asks) return;
    const ctrl = new AbortController();
    const t = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(term)}`, { signal: ctrl.signal, cache: "no-store" });
        const body: unknown = await res.json().catch(() => null);
        if (!res.ok) {
          const message = body && typeof body === "object" && "error" in body && typeof body.error === "string" ? body.error : SEARCH_DOWN;
          setFailed({ q: term, message });
          return;
        }
        const groups = body && typeof body === "object" && "groups" in body && Array.isArray(body.groups) ? (body.groups as SearchGroup[]) : [];
        setResults({ q: term, groups });
      } catch {
        if (!ctrl.signal.aborted) setFailed({ q: term, message: SEARCH_DOWN });
      }
    }, 180);
    return () => {
      ctrl.abort();
      window.clearTimeout(t);
    };
  }, [term, asks]);

  const waiting = asks && results?.q !== term && failed?.q !== term;
  const error = asks && failed?.q === term ? failed.message : null;

  const groups: SearchGroup[] = useMemo(() => {
    if (!term) {
      const start = START.map((href) => pages.find((p) => p.href === href)).filter((p): p is PageEntry => Boolean(p));
      return [{ label: "Go to", hits: start.map((p) => ({ kind: "page" as const, key: `page:${p.href}`, title: p.label, href: p.href })) }];
    }
    const pageHits = matchPages(pages, term);
    // while the next answer is on its way, the last one stays on screen
    const fromDb = asks && results ? results.groups : [];
    return [...fromDb, ...(pageHits.length ? [{ label: "Pages", hits: pageHits }] : [])];
  }, [term, pages, results, asks]);

  const flat = useMemo(() => groups.flatMap((g) => g.hits), [groups]);
  const current = Math.min(active, Math.max(0, flat.length - 1));

  // keep the chosen row in view
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [current, flat]);

  const go = (hit: SearchHit | undefined) => {
    if (!hit) return;
    onClose();
    startNavProgress();
    router.push(hit.href);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "Tab") {
      // the box is the only stop inside the search
      e.preventDefault();
      inputRef.current?.focus();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive(flat.length ? (current + 1) % flat.length : 0);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive(flat.length ? (current - 1 + flat.length) % flat.length : 0);
    } else if (e.key === "Enter") {
      e.preventDefault();
      go(flat[current]);
    }
  };

  const optionId = (i: number) => `${listId}-o${i}`;
  let index = -1;

  return (
    <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-label="Search" onKeyDown={onKeyDown}>
      <button ref={backdropRef} type="button" tabIndex={-1} aria-label="Close search" className="absolute inset-0 cursor-default bg-black/45" onClick={onClose} />
      <div ref={panelRef} className="relative mx-auto mt-[10vh] w-[calc(100vw-24px)] max-w-[620px] overflow-hidden rounded-[16px] bg-card shadow-[0_24px_60px_-12px_rgba(0,0,0,0.45)] ring-1 ring-black/5">
        {/* the bar shows the box has focus: a Dark Azure line under it */}
        <div className="flex items-center gap-2.5 border-b border-line px-4 focus-within:border-azure">
          <Icon name="search" size={16} className="shrink-0 text-muted" />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setActive(0);
            }}
            role="combobox"
            aria-expanded={flat.length > 0}
            aria-controls={listId}
            aria-activedescendant={flat.length ? optionId(current) : undefined}
            aria-autocomplete="list"
            aria-label="Search anything"
            placeholder="Search clients, TRNs, tasks, invoices, dates, pages…"
            autoComplete="off"
            spellCheck={false}
            data-focus="self"
            className="h-12 min-w-0 flex-1 bg-transparent text-[14px] text-ink placeholder:text-muted focus:outline-none"
          />
          {waiting ? <Icon name="spinner" size={15} className="shrink-0 animate-spin text-muted" /> : null}
          <kbd className="shrink-0 rounded-[5px] border border-line-strong px-1.5 font-sans text-[10.5px] leading-[17px] text-muted">Esc</kbd>
        </div>

        <div ref={listRef} id={listId} role="listbox" aria-label="Results" aria-busy={waiting} className="max-h-[min(60vh,520px)] overflow-y-auto overscroll-contain p-2 [scrollbar-width:thin]">
          {groups.map((g) => (
            <div key={g.label} role="group" aria-label={g.label} className="mb-1 last:mb-0">
              <p aria-hidden className="px-2.5 pt-2 pb-1 text-[11px] font-semibold tracking-wide text-muted uppercase">
                {g.label}
              </p>
              {g.hits.map((hit) => {
                index += 1;
                const i = index;
                const on = i === current;
                return (
                  <Link
                    key={hit.key}
                    id={optionId(i)}
                    role="option"
                    aria-selected={on}
                    href={hit.href}
                    onClick={onClose}
                    onMouseMove={() => setActive(i)}
                    tabIndex={-1}
                    className={cx("flex items-center gap-3 rounded-[10px] px-2.5 py-2", on ? "bg-azure-soft" : "")}
                  >
                    <span aria-hidden className={cx("flex size-8 shrink-0 items-center justify-center rounded-[9px]", on ? "bg-azure text-white" : "bg-soft text-ink-2 ring-1 ring-line")}>
                      <Icon name={KIND_ICON[hit.kind]} size={15} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-semibold text-ink">{hit.title}</span>
                      {hit.sub ? <span className="block truncate text-[12px] text-muted">{hit.sub}</span> : null}
                    </span>
                    {on ? <Icon name="arrowRight" size={14} className="shrink-0 text-azure-strong" /> : null}
                  </Link>
                );
              })}
            </div>
          ))}

          {term && flat.length === 0 ? (
            <p className="px-3 py-8 text-center text-[13px] text-muted" role="status">
              {error ?? (waiting ? "Searching…" : term.length < MIN_QUERY && !pagesOnly ? "Keep typing…" : `Nothing found for “${term}”.`)}
            </p>
          ) : null}
          {error && flat.length > 0 ? (
            <p className="px-3 py-2 text-[12px] text-red-text" role="status">
              {error}
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line bg-soft px-4 py-2 text-[11.5px] text-muted">
          <span>
            <kbd className="font-sans font-semibold text-ink-2">↑↓</kbd> move
          </span>
          <span>
            <kbd className="font-sans font-semibold text-ink-2">Enter</kbd> open
          </span>
          <span className="ml-auto">{pagesOnly ? "Preview: pages only" : "Try a name, a TRN, an invoice number or a date like 16 Dec"}</span>
        </div>
      </div>
    </div>
  );
}

'use client';

import Link from 'next/link';
import { useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { cx } from '@/components/ui/basics';
import { gsap, reducedMotion } from './gsap';

export interface TabItem {
  key: string;
  href: string;
  label: ReactNode;
  current: boolean;
  /** Extra attributes for tests. */
  testId?: string;
}

/**
 * The looks the app's tab bars already had. `on` is the chosen tab's look: before the
 * page's JavaScript starts it sits on the tab itself; after that a single highlight
 * glides between the tabs.
 */
const LOOKS = {
  /** grey box, the chosen tab a white chip (Proposals, Payments, service lists) */
  chip: {
    bar: 'relative inline-flex flex-wrap gap-1 rounded-[10px] bg-soft p-1 text-[13px]',
    item: 'relative z-[1] rounded-[8px] px-3 py-1.5 transition-colors',
    off: 'text-muted hover:text-ink',
    on: 'font-medium text-ink',
    onBox: 'bg-card shadow-[0_0_0_1px_var(--color-line)]',
    glider: 'rounded-[8px] bg-card shadow-[0_0_0_1px_var(--color-line)]',
  },
  /** a line under the chosen tab (client profile, Settings) */
  line: {
    bar: 'relative flex gap-0.5 overflow-x-auto border-b border-line [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
    item: 'relative z-[1] -mb-px flex items-center gap-1.5 border-b-2 border-transparent px-3 py-2 text-[13.5px] whitespace-nowrap transition-colors',
    off: 'text-muted hover:text-ink',
    on: 'font-medium text-ink',
    onBox: 'border-ink',
    glider: 'h-0.5 bg-ink',
  },
  /** dark pill (the dashboard's My work / Everyone) */
  dark: {
    bar: 'relative inline-flex rounded-full bg-soft p-0.5 text-[12.5px]',
    item: 'relative z-[1] rounded-full px-3 py-1 font-medium transition-colors',
    off: 'text-ink-2 hover:text-ink',
    on: 'text-on-ink',
    onBox: 'bg-ink',
    glider: 'rounded-full bg-ink',
  },
  /** white pill on grey (the calendar) */
  white: {
    bar: 'relative inline-flex rounded-full bg-soft p-1',
    item: 'relative z-[1] flex items-center gap-1.5 rounded-full px-3.5 py-1 text-[12.5px] font-medium transition-colors',
    off: 'text-muted hover:text-ink',
    on: 'text-ink',
    onBox: 'bg-card shadow-[0_1px_3px_rgba(22,24,29,0.1)]',
    glider: 'rounded-full bg-card shadow-[0_1px_3px_rgba(22,24,29,0.1)]',
  },
} as const;

export type TabLook = keyof typeof LOOKS;

const noSubscribe = () => () => {};
/** False on the server and while the page starts; true once the browser runs it. */
function useStarted(): boolean {
  return useSyncExternalStore(noSubscribe, () => true, () => false);
}

export function SlidingTabs({ items, look = 'chip', label, className, itemClassName, barTestId }: { items: TabItem[]; look?: TabLook; label: string; className?: string; itemClassName?: string; barTestId?: string }) {
  const L = LOOKS[look];
  const bar = useRef<HTMLElement>(null);
  const glider = useRef<HTMLSpanElement>(null);
  const live = useStarted();
  const [picked, setPicked] = useState<string | null>(null);
  const currentKey = items.find((i) => i.current)?.key ?? null;
  // A click shows straight away; when the new page arrives, it is the page's choice again.
  const [seen, setSeen] = useState(currentKey);
  if (seen !== currentKey) {
    setSeen(currentKey);
    setPicked(null);
  }
  const active = picked ?? currentKey;
  const placed = useRef(false);

  useLayoutEffect(() => {
    const nav = bar.current;
    const g = glider.current;
    if (!nav || !g) return;
    const place = (animate: boolean) => {
      const el = nav.querySelector<HTMLElement>(`[data-tab="${CSS.escape(active ?? '')}"]`);
      if (!el) {
        gsap.set(g, { opacity: 0 });
        return;
      }
      const box = look === 'line' ? { x: el.offsetLeft, y: el.offsetTop + el.offsetHeight - 2, width: el.offsetWidth, height: 2 } : { x: el.offsetLeft, y: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight };
      if (animate && placed.current && !reducedMotion()) gsap.to(g, { ...box, opacity: 1, duration: 0.34, ease: 'power3.out', overwrite: true });
      else gsap.set(g, { ...box, opacity: 1 });
      placed.current = true;
    };
    place(true);
    const resize = new ResizeObserver(() => place(false));
    resize.observe(nav);
    return () => resize.disconnect();
  }, [active, look, live]);

  return (
    <nav ref={bar} aria-label={label} data-testid={barTestId} className={cx(L.bar, className)}>
      <span ref={glider} aria-hidden className={cx('pointer-events-none absolute top-0 left-0 opacity-0', L.glider, !live && 'hidden')} />
      {items.map((t) => {
        const on = t.key === active;
        return (
          <Link
            key={t.key}
            href={t.href}
            data-tab={t.key}
            data-testid={t.testId}
            aria-current={t.current ? 'page' : undefined}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
              setPicked(t.key);
            }}
            className={cx(L.item, on ? L.on : L.off, !live && on && L.onBox, itemClassName)}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}

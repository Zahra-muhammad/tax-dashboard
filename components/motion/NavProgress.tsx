'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { gsap, reducedMotion } from './gsap';

const START = 'finapt:navigate';

/** For a jump made in code (router.push) rather than a link: start the line now. */
export function startNavProgress(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(START));
}

interface Bar {
  el: HTMLDivElement;
  running: boolean;
  safety: ReturnType<typeof setTimeout> | null;
}

function startBar(bar: Bar): void {
  bar.running = true;
  gsap.killTweensOf(bar.el);
  gsap.set(bar.el, { opacity: 1, scaleX: 0.04 });
  if (reducedMotion()) gsap.set(bar.el, { scaleX: 0.6 });
  else gsap.to(bar.el, { scaleX: 0.82, duration: 6, ease: 'power4.out' });
  if (bar.safety) clearTimeout(bar.safety);
  bar.safety = setTimeout(() => finishBar(bar), 15000);
}

function finishBar(bar: Bar): void {
  bar.running = false;
  if (bar.safety) clearTimeout(bar.safety);
  gsap.killTweensOf(bar.el);
  if (reducedMotion()) {
    gsap.set(bar.el, { opacity: 0, scaleX: 0 });
    return;
  }
  gsap.to(bar.el, { scaleX: 1, duration: 0.18, ease: 'power1.out', onComplete: () => void gsap.to(bar.el, { opacity: 0, duration: 0.25 }) });
}

/**
 * A thin line along the top of the screen. It starts the moment a link inside the app is
 * clicked (so the click always shows something straight away) and finishes when the new
 * page is there. With "reduce motion" it simply shows and hides.
 */
export function NavProgress() {
  const ref = useRef<HTMLDivElement>(null);
  const bar = useRef<Bar | null>(null);
  const pathname = usePathname();
  const search = useSearchParams().toString();

  useEffect(() => {
    if (!ref.current) return;
    const b: Bar = { el: ref.current, running: false, safety: null };
    bar.current = b;
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.('a[href]');
      if (!(a instanceof HTMLAnchorElement) || a.target || a.hasAttribute('download')) return;
      const to = new URL(a.href, location.href);
      if (to.origin !== location.origin || to.pathname.startsWith('/api/')) return;
      if (to.pathname === location.pathname && to.search === location.search) return; // same page (or a #section)
      startBar(b);
    };
    const onStart = () => startBar(b);
    document.addEventListener('click', onClick);
    window.addEventListener(START, onStart);
    return () => {
      document.removeEventListener('click', onClick);
      window.removeEventListener(START, onStart);
      if (b.safety) clearTimeout(b.safety);
    };
  }, []);

  // The address changed: the new page is on the screen.
  useEffect(() => {
    if (bar.current?.running) finishBar(bar.current);
  }, [pathname, search]);

  return <div ref={ref} aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-[60] h-[2.5px] origin-left scale-x-0 bg-azure-light opacity-0" />;
}

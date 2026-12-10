'use client';

import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { animateIn, motionState, reducedMotion } from './gsap';

const LOADING = '[aria-label="Loading"]';

/**
 * Wraps every page (app/(app)/template.tsx, which starts again on each page change).
 * When the page's content arrives (straight away, or after the grey loading shapes), its
 * blocks glide in. The wrapper has no box of its own (display: contents), so the page
 * lays out exactly as before.
 */
export function PageEnter({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const root = ref.current;
    const first = !motionState.booted;
    motionState.booted = true;
    if (!root || reducedMotion()) return;
    let loading = root.querySelector(LOADING) !== null;
    if (!first && !loading) animateIn(root);
    // The loading shapes are swapped for the page when it arrives: animate it then.
    const watch = new MutationObserver(() => {
      const now = root.querySelector(LOADING) !== null;
      if (loading && !now) animateIn(root);
      loading = now;
    });
    watch.observe(root, { childList: true });
    return () => watch.disconnect();
  }, []);

  return (
    <div ref={ref} className="contents">
      {children}
    </div>
  );
}

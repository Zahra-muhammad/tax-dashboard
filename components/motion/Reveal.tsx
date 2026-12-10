'use client';

import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { animateIn } from './gsap';

/**
 * Content that changes with a tab or filter (same page, new content): when `k` changes,
 * the new content glides in. Not on the first show (the page's own entrance does that).
 */
export function Reveal({ k, children, className }: { k: string; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const shown = useRef(k);

  useLayoutEffect(() => {
    if (shown.current === k) return;
    shown.current = k;
    if (ref.current) animateIn(ref.current, { y: 6, stagger: 0.03 });
  }, [k]);

  return (
    <div ref={ref} className={className ?? 'contents'}>
      {children}
    </div>
  );
}

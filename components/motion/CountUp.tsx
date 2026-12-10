'use client';

import { useLayoutEffect, useRef } from 'react';
import { numberInText, writeLike } from '@/lib/motion/count';
import { gsap, motionState, reducedMotion } from './gsap';

/**
 * A figure that counts up to its value: from 0 when a page opens (not the first page of a
 * visit, which is already on screen), and from where it is to the new value when it
 * changes (the calculator, as you type). The text it ends on is always exactly `text`;
 * screen readers hear only the final figure (aria-busy while it counts).
 */
export function CountUp({ text, className, duration = 0.7 }: { text: string; className?: string; duration?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  /** The number on screen right now (null before the first show). */
  const shown = useRef<number | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const target = numberInText(text);
    if (!target || reducedMotion()) {
      el.textContent = text;
      shown.current = target?.value ?? null;
      return;
    }
    const from = shown.current ?? (motionState.booted ? 0 : target.value);
    if (from === target.value) {
      el.textContent = text;
      shown.current = from;
      return;
    }
    const counter = { v: from };
    el.setAttribute('aria-busy', 'true');
    el.textContent = writeLike(from, target);
    const tween = gsap.to(counter, {
      v: target.value,
      duration,
      ease: 'power2.out',
      onUpdate: () => {
        shown.current = counter.v;
        el.textContent = writeLike(counter.v, target);
      },
      onComplete: () => {
        shown.current = target.value;
        el.textContent = text;
        el.removeAttribute('aria-busy');
      },
    });
    return () => {
      tween.kill();
      el.removeAttribute('aria-busy');
    };
  }, [text, duration]);

  return (
    <span ref={ref} className={className}>
      {text}
    </span>
  );
}

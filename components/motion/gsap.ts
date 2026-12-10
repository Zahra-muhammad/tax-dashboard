'use client';

/**
 * GSAP, set up once for the whole app. Every animation here is short (under half a
 * second) and only ever runs in the browser. People who ask their computer for less
 * motion (the "reduce motion" setting) get none: things simply appear. The browser
 * tests run that way too, so they never read a number half-way through counting.
 */
import { gsap } from 'gsap';
import { useGSAP } from '@gsap/react';

gsap.registerPlugin(useGSAP);
gsap.defaults({ ease: 'power3.out', duration: 0.32 });

export { gsap, useGSAP };

export function reducedMotion(): boolean {
  return typeof window === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * The first page of a visit is already on the screen when the app starts, so it is not
 * animated in (it would blink). Every page after that (a click in the menu, a tab) is.
 */
export const motionState = { booted: false };

/** The blocks to animate in a container: its children, or its only child's children. */
export function blocksOf(root: Element, max = 10): HTMLElement[] {
  let kids = Array.from(root.children).filter((c): c is HTMLElement => c instanceof HTMLElement);
  if (kids.length === 1 && kids[0]!.children.length > 1 && getComputedStyle(kids[0]!).display !== 'contents') {
    kids = Array.from(kids[0]!.children).filter((c): c is HTMLElement => c instanceof HTMLElement);
  }
  return kids.filter((k) => getComputedStyle(k).display !== 'none').slice(0, max);
}

/** Fade and lift a page's blocks in, one after the other; rows inside [data-stagger] follow. */
export function animateIn(root: Element, opts: { y?: number; stagger?: number } = {}): void {
  if (reducedMotion()) return;
  const blocks = blocksOf(root);
  if (!blocks.length) return;
  gsap.killTweensOf(blocks);
  gsap.fromTo(blocks, { opacity: 0, y: opts.y ?? 10 }, { opacity: 1, y: 0, duration: 0.34, stagger: opts.stagger ?? 0.04, clearProps: 'opacity,transform' });
  root.querySelectorAll<HTMLElement>('[data-stagger]').forEach((list) => {
    const rows = Array.from(list.children).slice(0, 16);
    gsap.fromTo(rows, { opacity: 0, y: 6 }, { opacity: 1, y: 0, duration: 0.28, stagger: 0.022, delay: 0.06, clearProps: 'opacity,transform' });
  });
}

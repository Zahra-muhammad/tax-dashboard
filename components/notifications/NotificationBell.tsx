"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { gsap, reducedMotion } from "@/components/motion/gsap";
import { Button, cx, EmptyState } from "@/components/ui/basics";
import { Icon } from "@/components/ui/icons";
import type { Role } from "@/lib/auth/permissions";
import { badgeText, openLink } from "@/lib/notifications/types";
import { dubaiToday } from "@/lib/tax-rules/dates";
import { NotificationRow } from "./NotificationRow";
import type { Notifications } from "./useNotifications";

/** The bell on the dark frame: next to the logo on laptops, in the top bar on phones. */
export function BellButton({ unread, open, onClick, className }: { unread: number; open: boolean; onClick: () => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-haspopup="dialog"
      aria-expanded={open}
      title="Notifications"
      data-testid="bell"
      className={cx("relative flex shrink-0 items-center justify-center text-frame-text transition-colors hover:text-frame-ink", open && "text-frame-ink", className)}
    >
      <Icon name="bell" size={17} />
      <span className="sr-only">Notifications</span>
      {unread > 0 ? (
        // data-count: the exact number ("9+" on screen above 9), for the browser tests
        <span data-testid="bell-count" data-count={unread} className="absolute -top-1 -right-1 min-w-[17px] rounded-full bg-red-solid px-1 text-center text-[10.5px] leading-[17px] font-semibold text-white tabular-nums">
          {badgeText(unread)}
          <span className="sr-only"> unread</span>
        </span>
      ) : null}
    </button>
  );
}

/** The panel the bell opens: newest first, unread in bold. Beside the menu on laptops, under the top bar on phones. */
export function NotificationPanel({ data, role, onClose }: { data: Notifications; role: Role; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const { refresh } = data;

  useEffect(() => refresh(), [refresh]);

  // the keyboard goes into the panel, and back to the bell when it closes
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (!document.activeElement || document.activeElement === document.body) before?.focus();
    };
  }, [onClose]);

  useLayoutEffect(() => {
    if (reducedMotion() || !box.current) return;
    gsap.fromTo(box.current, { opacity: 0, y: -6 }, { opacity: 1, y: 0, duration: 0.18, clearProps: "transform,opacity" });
  }, []);
  // "2h ago" counts from when the panel was opened (it is mounted only while open)
  const [openedAt] = useState(() => Date.now());

  const today = dubaiToday();
  return (
    <div className="fixed inset-0 z-40">
      <button type="button" aria-label="Close notifications" tabIndex={-1} className="absolute inset-0 cursor-default bg-black/10" onClick={onClose} />
      <div
        ref={box}
        role="dialog"
        aria-label="Notifications"
        tabIndex={-1}
        className="absolute inset-x-2 top-[60px] flex max-h-[calc(100dvh-72px)] flex-col overflow-hidden rounded-card border border-line bg-card text-ink shadow-[0_12px_32px_rgba(22,24,29,0.16)] outline-none lg:inset-x-auto lg:top-2.5 lg:left-[232px] lg:max-h-[min(640px,calc(100vh-20px))] lg:w-[400px]"
      >
        <div className="flex items-center justify-between gap-3 border-b border-divider px-4 py-3">
          <h2 className="text-[15px] font-semibold">Notifications</h2>
          <div className="flex items-center gap-1">
            {data.unread > 0 ? (
              <Button type="button" variant="ghost" className="h-7 px-2 text-[12.5px] font-normal text-azure-strong" onClick={data.readAll}>
                Mark all as read
              </Button>
            ) : null}
            <button type="button" onClick={onClose} className="flex size-7 items-center justify-center rounded-[8px] text-muted hover:bg-hover hover:text-ink">
              <span aria-hidden>✕</span>
              <span className="sr-only">Close</span>
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4">
          {data.items === null ? (
            <p className="py-8 text-center text-[13px] text-muted" role={data.failed ? "alert" : undefined}>
              {data.failed ? "Notifications couldn’t be loaded. Please try again in a moment." : "Loading…"}
            </p>
          ) : data.items.length === 0 ? (
            <EmptyState title="Nothing yet">Work assigned to you, deadlines, client documents and approvals will show here.</EmptyState>
          ) : (
            <ul className="divide-y divide-divider">
              {data.items.map((n) => (
                // a fresh answer from the server replaces what the click had already shown
                <li key={`${n.id}:${n.unread}`}>
                  <NotificationRow item={{ ...n, href: openLink(n.link, role) }} today={today} now={openedAt} onOpen={openLink(n.link, role) ? onClose : undefined} />
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-divider px-4 py-2.5 text-[12.5px]">
          <Link href="/notifications" onClick={onClose} className="font-medium text-azure-strong hover:underline">
            View all
          </Link>
          <Link href="/account#notifications" onClick={onClose} className="text-muted hover:text-ink hover:underline">
            Settings
          </Link>
        </div>
      </div>
    </div>
  );
}

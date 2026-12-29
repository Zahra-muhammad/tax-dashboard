"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { cx } from "@/components/ui/basics";
import { agoLabel } from "@/lib/notifications/types";
import type { IsoDate } from "@/lib/tax-rules/dates";
import { feedIcon, whenLabel } from "./look";
import { markRead } from "./read";

export interface RowItem {
  id: string;
  kind: string;
  title: string;
  body: string | null;
  /** the page it opens; null = nothing to open, a click only marks it as read */
  href: string | null;
  created_at: string;
  unread: boolean;
}

/**
 * One notification: bold while unread; clicking it marks it as read and opens its task, client or
 * page. Used by the bell's panel, the Notifications page and the dashboard's Updates.
 */
export function NotificationRow({
  item,
  today,
  onOpen,
  readOnly = false,
  now,
  className,
}: {
  item: RowItem;
  today: IsoDate;
  onOpen?: () => void;
  readOnly?: boolean;
  /** the time the list was opened: shows "2h ago" (the bell) instead of "Today, 14:05" */
  now?: number;
  className?: string;
}) {
  // it turns "read" at once; if the server says otherwise, the next refresh shows it again
  const [read, setRead] = useState(false);
  const unread = item.unread && !read;
  const icon = feedIcon(item.kind);

  const open = () => {
    if (unread && !readOnly) {
      setRead(true);
      void markRead([item.id]).then((ok) => {
        if (!ok) setRead(false);
      });
    }
    onOpen?.();
  };

  const inner: ReactNode = (
    <>
      <span aria-hidden className={cx("flex size-8 shrink-0 items-center justify-center rounded-full text-[13px] font-bold", icon.className)}>
        {icon.glyph}
      </span>
      <span className="min-w-0 flex-1">
        <span className={cx("block text-[13.5px] leading-snug break-words", unread ? "font-semibold text-ink" : "font-normal text-ink-2")}>{item.title}</span>
        <span className="block text-[12.5px] leading-snug break-words text-muted">
          {item.body ? `${item.body} · ` : ""}
          {now !== undefined ? agoLabel(item.created_at, now) : whenLabel(item.created_at, today)}
        </span>
      </span>
      {unread ? (
        <span className="mt-2 size-1.5 shrink-0 rounded-full bg-azure">
          <span className="sr-only">Unread</span>
        </span>
      ) : null}
    </>
  );
  const look = cx("flex w-full items-start gap-3 py-2.5 text-left hover:bg-hover/70", className);

  if (item.href) {
    return (
      <Link href={item.href} onClick={open} className={look} data-unread={unread || undefined}>
        {inner}
      </Link>
    );
  }
  if (unread && !readOnly) {
    return (
      <button type="button" onClick={open} className={look} data-unread title="Mark as read">
        {inner}
      </button>
    );
  }
  return (
    <div className={look} data-unread={unread || undefined}>
      {inner}
    </div>
  );
}

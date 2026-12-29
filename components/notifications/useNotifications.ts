"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { z } from "zod";
import { countsSchema, notificationSchema, type NotificationItem } from "@/lib/notifications/types";
import { markRead, NOTIFICATIONS_CHANGED } from "./read";

const answerSchema = z.object({ items: z.array(notificationSchema), counts: countsSchema });
/** coming back to the page after this long looks for news, in case the live line was down */
const STALE_MS = 30_000;
/** while the live line is down, look for news this often (only while the page is on screen) */
const FALLBACK_MS = 60_000;

export interface Notifications {
  unread: number;
  /** null until the first look */
  items: NotificationItem[] | null;
  failed: boolean;
  refresh: () => void;
  readAll: () => void;
}

/**
 * The bell's data. The number comes with each page from the server; after that Supabase Realtime
 * says "something is new" (it sends a person only their own entries: the database's row rules) and
 * the list is read again from our own server. Nothing is shown straight from the live message.
 * While the live line isn't connected, it looks again every 60 seconds instead.
 */
export function useNotifications(fromServer: number, enabled: boolean): Notifications {
  const [unread, setUnread] = useState(fromServer);
  const [items, setItems] = useState<NotificationItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  // the server sends a fresh number each time the page is drawn again (after an action)
  const [seen, setSeen] = useState(fromServer);
  if (seen !== fromServer) {
    setSeen(fromServer);
    setUnread(fromServer);
  }
  const last = useRef({ asked: 0, at: 0 });

  const refresh = useCallback(() => {
    const turn = ++last.current.asked;
    last.current.at = Date.now();
    void (async () => {
      try {
        const res = await fetch("/api/notifications", { cache: "no-store" });
        // logged out meanwhile: the answer is the login page
        if (!res.ok || res.redirected) throw new Error("not available");
        const answer = answerSchema.parse(await res.json());
        if (turn !== last.current.asked) return; // a newer look is on its way
        setItems(answer.items);
        setUnread(answer.counts.unread);
        setFailed(false);
      } catch {
        if (turn === last.current.asked) setFailed(true);
      }
    })();
  }, []);

  const readAll = useCallback(() => {
    setUnread(0);
    setItems((list) => list?.map((i) => ({ ...i, unread: false })) ?? null);
    void markRead(null).then((ok) => {
      if (!ok) refresh();
    });
  }, [refresh]);

  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let close: (() => void) | undefined;
    // true while Supabase Realtime is connected; otherwise the 60-second look below takes over
    let live = false;
    const fallback = setInterval(() => {
      if (!live && document.visibilityState === "visible") refresh();
    }, FALLBACK_MS);
    // a batch (ten tasks assigned at once) is one look, not ten
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(refresh, 250);
    };
    const onVisible = () => {
      if (document.visibilityState === "visible" && Date.now() - last.current.at > STALE_MS) soon();
    };
    window.addEventListener(NOTIFICATIONS_CHANGED, soon);
    document.addEventListener("visibilitychange", onVisible);

    void (async () => {
      try {
        const { createBrowserSupabase } = await import("@/lib/supabase/browser");
        const supabase = createBrowserSupabase();
        await supabase.realtime.setAuth(); // as the logged-in person, so the row rules apply
        if (stopped) return;
        let joined = false;
        const channel = supabase
          .channel("my-notifications")
          .on("postgres_changes", { event: "*", schema: "public", table: "notifications" }, soon)
          .subscribe((status) => {
            live = status === "SUBSCRIBED";
            if (!live) return;
            if (joined) soon(); // the line was down: look for what was missed
            joined = true;
          });
        close = () => void supabase.removeChannel(channel);
      } catch {
        // no live line: the 60-second look, every page and coming back to the tab keep the number fresh
      }
    })();

    return () => {
      stopped = true;
      clearTimeout(timer);
      clearInterval(fallback);
      window.removeEventListener(NOTIFICATIONS_CHANGED, soon);
      document.removeEventListener("visibilitychange", onVisible);
      close?.();
    };
  }, [enabled, refresh]);

  return { unread, items, failed, refresh, readAll };
}

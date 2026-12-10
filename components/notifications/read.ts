/** The open pages listen for this, so the number on the bell follows what was just read. */
export const NOTIFICATIONS_CHANGED = "finapt:notifications-changed";

/**
 * Marks notifications as read (null = all of mine). `keepalive`: it still reaches the server when
 * the click also opens another page. Returns false when it couldn't be saved.
 */
export async function markRead(ids: string[] | null): Promise<boolean> {
  try {
    const res = await fetch("/api/notifications/read", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids }),
      keepalive: true,
    });
    const ok = res.ok && !res.redirected;
    if (ok) window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED));
    return ok;
  } catch {
    return false;
  }
}

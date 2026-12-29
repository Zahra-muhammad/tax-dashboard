"use client";

import { useActionState } from "react";
import { saveNotificationSettingsAction, type SettingsState } from "@/app/(app)/notifications/actions";
import { Button } from "@/components/ui/basics";
import { DELIVERIES, DELIVERY_LABELS, NOTIFICATION_TYPES, type Delivery, type NotificationType } from "@/lib/notifications/types";

/** "What do you want to hear about?": one row per type of notification, and one email switch. */
export function NotificationSettings({ current, emailMe }: { current: Partial<Record<NotificationType, Delivery>>; emailMe: boolean }) {
  const [state, action, pending] = useActionState<SettingsState, FormData>(saveNotificationSettingsAction, {});
  return (
    <form action={action}>
      <ul className="divide-y divide-divider px-5">
        {NOTIFICATION_TYPES.map((t) => (
          <li key={t.type} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3">
            <div className="min-w-0 flex-1 basis-64">
              <label htmlFor={`notify-${t.type}`} className="text-[13.5px] font-medium">
                {t.label}
              </label>
              <p id={`notify-${t.type}-help`} className="text-[12.5px] text-muted">
                {t.help}
              </p>
            </div>
            <select
              // after saving, the form shows what the database has
              key={current[t.type] ?? "app"}
              id={`notify-${t.type}`}
              name={t.type}
              defaultValue={current[t.type] ?? "app"}
              aria-describedby={`notify-${t.type}-help`}
              className="h-9 w-full rounded-[9px] border border-line-strong bg-card px-2.5 text-[13.5px] sm:w-[200px]"
            >
              {DELIVERIES.map((d) => (
                <option key={d} value={d}>
                  {DELIVERY_LABELS[d]}
                </option>
              ))}
            </select>
          </li>
        ))}
      </ul>
      <div className="border-t border-divider px-5 py-3">
        <label className="flex items-start gap-2.5 text-[13.5px]">
          {/* after saving, the form shows what the database has */}
          <input key={String(emailMe)} type="checkbox" name="email_me" defaultChecked={emailMe} aria-describedby="email-me-help" className="mt-0.5 size-4 accent-azure" />
          <span>
            <span className="font-medium">Also email me my notifications</span>
            <span id="email-me-help" className="block text-[12.5px] text-muted">
              For now these emails only go to a demo outbox the Admin can read: nothing is sent to your inbox yet.
            </span>
          </span>
        </label>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-3 border-t border-divider px-5 py-4">
        <div className="flex items-center gap-3">
          <p role="status" className="text-[13px]">
            {pending ? null : state.error ? <span className="text-red-text">{state.error}</span> : state.ok ? <span className="text-green-text">Saved.</span> : null}
          </p>
          <Button type="submit" disabled={pending}>
            {pending ? "Saving…" : "Save"}
          </Button>
        </div>
      </div>
    </form>
  );
}

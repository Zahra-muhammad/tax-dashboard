import { emailLive } from "@/lib/env";

/** What really happens to a client email: it goes out, or (emails switched off) nothing is sent. */
export function emailNote(on: string, off: string): string {
  return emailLive() ? on : `Emails are switched off, so nothing was sent${off ? `: ${off}` : ""}.`;
}

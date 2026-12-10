import type { NextRequest } from "next/server";
import { z } from "zod";
import type { AskEvent } from "@/lib/assistant/ask";
import { chatIdSchema } from "@/lib/assistant/chats";
import { getCurrentUser } from "@/lib/auth/session";
import { askAssistant, BROKEN } from "@/lib/data/assistant-chat";
import { logError } from "@/lib/log-error";
import { createClient } from "@/lib/supabase/server";

/** Claude may look several things up before it answers; after this the simple assistant takes over. */
export const maxDuration = 60;
const CLAUDE_MS = 45_000;

const askSchema = z.object({
  text: z.string().trim().min(1, "Type a question first.").max(2000, "Please keep it under 2,000 characters."),
  path: z.string().max(500).refine((p) => p.startsWith("/") && !p.startsWith("//")).catch("/dashboard"),
  /** one of the person's own chats, or null to start a new one */
  chat: chatIdSchema.nullable(),
});

/**
 * One question to the assistant. The reply comes in lines of JSON: what it is doing at the moment
 * ("Looking at the tasks…"), then the answer. Runs as the logged-in person; it only reads, and a
 * change waits on a card for the Confirm button (app/(app)/assistant/actions.ts).
 */
export async function POST(request: NextRequest) {
  const p = askSchema.safeParse(await request.json().catch(() => null));
  if (!p.success) return Response.json({ error: p.error.issues[0]?.message ?? "Type a question first." }, { status: 400 });
  const user = await getCurrentUser();
  const supabase = await createClient();

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (e: AskEvent) => {
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(e)}\n`));
        } catch {
          // the person closed the page: the answer is still saved in their chat
        }
      };
      try {
        send(await askAssistant(supabase, user, p.data, (step) => send({ step }), AbortSignal.timeout(CLAUDE_MS)));
      } catch (error) {
        logError(error, { where: "assistant: ask" });
        send({ error: BROKEN });
      }
      try {
        controller.close();
      } catch {
        // already closed by the browser
      }
    },
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" } });
}

/** The browser's side of a question to the assistant: sends it and reads the lines that come back. */
import type { ChatTurn } from "./types";

export type AskEvent = { step: string } | { turn: ChatTurn } | { error: string };

/** The answer or an error; `onStep` is told what it is doing meanwhile. Throws if the server can't be reached. */
export async function ask(body: { text: string; path: string; chat: string | null }, onStep: (step: string) => void, f: typeof fetch = fetch): Promise<{ turn: ChatTurn } | { error: string }> {
  const res = await f("/api/assistant", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store" });
  if (!res.body || !/json/.test(res.headers.get("content-type") ?? "")) throw new Error("No answer from the server");
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let rest = "";
  for (;;) {
    const { value, done } = await reader.read();
    rest += value ?? "";
    const lines = rest.split("\n");
    rest = done ? "" : (lines.pop() ?? "");
    for (const line of lines) {
      if (!line.trim()) continue;
      const event = JSON.parse(line) as AskEvent;
      if ("step" in event) onStep(event.step);
      else return event;
    }
    if (done) throw new Error("The answer was cut off");
  }
}

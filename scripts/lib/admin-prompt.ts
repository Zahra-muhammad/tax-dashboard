/**
 * The questions `npm run create-admin` asks, with a password prompt that shows nothing.
 *
 * Why it is built this way: the first version closed one prompt and then switched
 * the console into "raw" mode by hand for the password. On Windows that can leave
 * the script waiting for keys that never arrive. Here ONE readline session asks
 * every question, and the password is hidden by muting what readline echoes back,
 * without touching the console mode. Works the same on Windows, macOS and Linux.
 */
import { createInterface } from "node:readline";
import { Writable } from "node:stream";

export interface Prompter {
  /** Asks a question and shows the answer as it is typed. */
  ask(question: string): Promise<string>;
  /** Asks a question and shows nothing at all while the answer is typed. */
  askHidden(question: string): Promise<string>;
  close(): void;
}

export function createPrompter(input: NodeJS.ReadableStream, output: NodeJS.WritableStream, onCancel: () => void): Prompter {
  let muted = false;
  // everything readline would print goes through here; while muted it's dropped
  const echo = new Writable({
    write(chunk: Buffer | string, _encoding, done) {
      if (!muted) output.write(chunk);
      done();
    },
  });
  // historySize 0: the arrow keys must never bring a typed password back
  const rl = createInterface({ input, output: echo, terminal: true, historySize: 0 });
  rl.on("SIGINT", onCancel); // Ctrl+C
  const question = (q: string) => new Promise<string>((resolve) => rl.question(q, resolve));

  return {
    ask: async (q) => (await question(q)).trim(),
    async askHidden(q) {
      output.write(q);
      muted = true;
      try {
        return await question("");
      } finally {
        muted = false;
        output.write("\n");
      }
    },
    close: () => rl.close(),
  };
}

/**
 * When the answers are piped in instead of typed (see README): three lines, in this
 * order: email, full name, password. For example from PowerShell, with the password
 * typed into `Read-Host -AsSecureString` (which shows only * while you type).
 * PowerShell ends each line with "\r\n"; that is not part of the answer.
 */
export async function readAnswersFromPipe(input: NodeJS.ReadableStream): Promise<{ email: string; fullName: string; password: string }> {
  let text = "";
  for await (const chunk of input) text += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
  const [email = "", fullName = "", password = ""] = text.replace(/^﻿/, "").split(/\r?\n/);
  return { email: email.trim(), fullName: fullName.trim(), password };
}

/**
 * npm run assistant:check
 * Has a short conversation with Claude, using the key in .env.local, about a made-up office: the
 * same way as in the app, so you can read how it answers. No client data is sent and the database
 * isn't touched. It costs a few cents. Your own question: npm run assistant:check "your question"
 */
import { chat, type Earlier } from "../lib/assistant/chat";
import { claudeClient, claudeConfig, DEFAULT_CLAUDE_MODEL, whyNot } from "../lib/assistant/claude";
import { office } from "../tests/unit/assistant-fixtures";
import { envFileName, loadEnv } from "./lib/env";

const PRICE: Record<string, { in: number; out: number }> = { "claude-opus-5-5": { in: 4, out: 20 }, "claude-haiku-5-5": { in: 0.1, out: 0.5 } };

async function main(): Promise<void> {
  loadEnv();
  const config = claudeConfig();
  if (!config) {
    console.log(`No ASSISTANT_API_KEY in ${envFileName()}: Claude is off, and nothing is sent to it.`);
    return;
  }
  const own = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const questions = own.length ? own : ["What should I do first today?", "Give the Coral Bay one to Sadaf"];
  const price = PRICE[config.model] ?? PRICE[DEFAULT_CLAUDE_MODEL]!;
  const earlier: Earlier[] = [];
  let cost = 0;
  console.log(`Asking ${config.model} about a made-up office…\n`);
  try {
    for (const text of questions) {
      const from = Date.now();
      const t = await chat({
        text,
        earlier,
        data: office("head"),
        config,
        client: claudeClient(config),
        onUsage: (u) => (cost += (u.input_tokens * price.in + (u.cache_creation_input_tokens ?? 0) * price.in * 1.25 + (u.cache_read_input_tokens ?? 0) * price.in * 0.05 + u.output_tokens * price.out) / 1_000_000),
      });
      earlier.push({ question: text, reply: t.reply, outcome: t.outcome, result: null });
      console.log(`You:    ${text}`);
      console.log(`Claude: ${t.reply.text.replace(/\]\([^)]*\)/g, "]").replace(/\n/g, "\n        ")}`);
      for (const q of t.reply.quotes ?? []) console.log(`        > ${q.text.replace(/\n/g, "\n        > ")}`);
      if (t.reply.card) console.log(`        [card: ${t.reply.card.title} | ${t.reply.card.lines.join(" | ")}]`);
      console.log(`        (${((Date.now() - from) / 1000).toFixed(1)} seconds; ${String(t.understood?.looked_at ?? "nothing looked up")})\n`);
    }
    console.log(`It works. This check cost about $${cost.toFixed(3)}.`);
  } catch (error) {
    console.error(`It doesn't work yet: ${whyNot(error)}.`);
    process.exitCode = 1;
  }
}

void main();

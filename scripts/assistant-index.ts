/**
 * npm run assistant:index
 * Reads the guide (docs/assistant-guide), the go-live checklist, the tax rules and the services,
 * and saves them in small parts for the assistant. Run it after you edit a guide file, and after
 * the tax rules or services change. It only writes the assistant's own table.
 *
 * With OLLAMA_URL set, our own model also works out what each part means, so a question in other
 * words finds it too. Without it everything still works, by the words alone.
 */
import { readChecklistFile, readGuideFiles } from "../lib/assistant/files";
import { docsFromDatabase, indexKnowledge } from "../lib/assistant/indexing";
import { embed, modelConfig } from "../lib/assistant/model";
import { dubaiToday } from "../lib/tax-rules/dates";
import { connect } from "./lib/db";
import { loadEnv, requireEnv } from "./lib/env";

async function main(): Promise<void> {
  loadEnv();
  const env = requireEnv("SUPABASE_DB_URL");
  const [guides, checklist] = await Promise.all([readGuideFiles(), readChecklistFile()]);
  const config = modelConfig();
  const { sql, close } = await connect(env.SUPABASE_DB_URL as string);
  try {
    const docs = [...checklist, ...(await docsFromDatabase(sql, dubaiToday()))];
    const r = await indexKnowledge(sql, { guides, docs, model: config?.embed ?? "", embed: config ? (texts) => embed(config, texts, "search_document", fetch, 120_000) : null });
    console.log(`Assistant: ${r.total} parts (${r.written} new or changed, ${r.archived} removed).`);
    if (r.embedded) console.log(`${r.embedded} parts read by the local model (${config?.embed}).`);
    if (r.withoutVector) console.log(config ? `${r.withoutVector} parts were not read by the local model at ${config.url}. Is Ollama running, with "ollama pull ${config.embed}" done? They are found by their words until then.` : "No OLLAMA_URL in .env.local: answers are found by words only. That is fine.");
  } finally {
    await close();
  }
}

main().catch((error: unknown) => {
  console.error("\nThe assistant's guide was not updated.\n", error instanceof Error ? error.message : error);
  process.exit(1);
});

/**
 * npm run assistant:check
 * Asks Claude one made-up question with the key in .env.local, to see that the key works.
 * No client data is sent, the database isn't touched, and it costs less than a cent.
 */
import { askClaude, claudeClient, claudeConfig, whyNot } from "../lib/assistant/claude";
import { COMMAND_PROMPT, commandSchema } from "../lib/assistant/model";
import { envFileName, loadEnv } from "./lib/env";

async function main(): Promise<void> {
  loadEnv();
  const config = claudeConfig();
  if (!config) {
    console.log(`No ASSISTANT_API_KEY in ${envFileName()}: Claude is off, and nothing is sent to it.`);
    return;
  }
  try {
    const answer = await askClaude(claudeClient(config), config, COMMAND_PROMPT, "could Sam take over the registrations from now on", commandSchema);
    if (answer?.intent !== "assign") throw new Error("unexpected answer");
    console.log(`It works: ${config.model} answered and understood the question.`);
  } catch (error) {
    console.error(`It doesn't work yet: ${whyNot(error)}.`);
    process.exitCode = 1;
  }
}

void main();

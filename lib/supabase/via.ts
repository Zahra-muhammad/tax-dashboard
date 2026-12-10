import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";

const store = new AsyncLocalStorage<"assistant">();

/**
 * Runs a change the person confirmed in the assistant. It uses the same server actions as the
 * screens; the only difference is one header (see server.ts), which the database writes to the
 * audit log as "via the assistant".
 */
export const viaAssistant = <T>(run: () => Promise<T>): Promise<T> => store.run("assistant", run);

export const currentVia = (): "assistant" | undefined => store.getStore();

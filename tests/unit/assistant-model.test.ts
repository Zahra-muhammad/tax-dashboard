import { beforeEach, describe, expect, it } from "vitest";
import { think } from "@/lib/assistant/brain";
import { commandFrom, embed, forgetModelState, localModel, modelConfig, trusted, warmUp, type ModelConfig } from "@/lib/assistant/model";
import type { Doc } from "@/lib/assistant/knowledge";
import { GUIDES, office, SADAF, TODAY } from "./assistant-fixtures";

const config: ModelConfig = { url: "http://127.0.0.1:11434", chat: "qwen3.5:4b", embed: "nomic-embed-text" };
const json = (x: unknown) => new Response(JSON.stringify(x), { status: 200 });

/** A pretend Ollama. Counts what it is asked. */
function fake(answer: unknown | (() => Response | Promise<Response>)) {
  const calls: { url: string; body: Record<string, unknown> | null }[] = [];
  const f = (async (url: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(url), body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null });
    if (String(url).endsWith("/api/version")) return json({ version: "1" });
    return typeof answer === "function" ? (answer as () => Response)() : json({ message: { content: JSON.stringify(answer) } });
  }) as typeof fetch;
  return { f, calls };
}
const nobody = (async () => {
  throw new TypeError("fetch failed");
}) as unknown as typeof fetch;

beforeEach(() => forgetModelState());

describe("where the model is", () => {
  it("off without OLLAMA_URL; defaults to the small models", () => {
    expect(modelConfig({})).toBeNull();
    expect(modelConfig({ OLLAMA_URL: " " })).toBeNull();
    expect(modelConfig({ OLLAMA_URL: "nonsense" })).toBeNull();
    expect(modelConfig({ OLLAMA_URL: "http://127.0.0.1:11434/" })).toEqual(config);
  });
  it("refuses Ollama's own cloud: our data stays on our server", () => {
    expect(modelConfig({ OLLAMA_URL: "https://ollama.com" })).toBeNull();
    expect(modelConfig({ OLLAMA_URL: "http://127.0.0.1:11434", OLLAMA_MODEL: "gpt-oss:120b-cloud" })).toBeNull();
  });
});

describe("free sentences", () => {
  const blank = { person: null, client: null, service: null, work: null };
  it("keeps only words the person typed; dates are read by our own code", () => {
    const text = "could sadaf take the registrations, by 15 Dec please";
    expect(commandFrom({ intent: "assign", ...blank, person: "Sadaf", work: "registrations" }, text, TODAY)).toMatchObject({ intent: "assign", who: "Sadaf", what: "registrations", due: "2026-12-15" });
    // a name, a client or work nobody mentioned is dropped, so the assistant asks for it
    expect(commandFrom({ intent: "assign", ...blank, person: "Priya", client: "Coral Bay", work: "VAT returns" }, text, TODAY)).toMatchObject({ intent: "assign", who: null, what: null });
  });
  it("unclear stays not understood", () => {
    expect(commandFrom({ intent: "unclear", ...blank }, "hmm", TODAY)).toBeNull();
  });
  it("sends the question to our server only, asks for JSON, and still needs Confirm", async () => {
    const { f, calls } = fake({ intent: "assign", ...blank, person: "sadaf", work: "registrations" });
    const t = await think("could sadaf take over the registrations from now on", null, office(), localModel(config, f));
    expect(t).toMatchObject({ engine: "model", outcome: "asked", action: null, draft: { personId: SADAF } });
    expect(calls.every((c) => c.url.startsWith(config.url))).toBe(true);
    expect(calls.at(-1)?.body).toMatchObject({ model: "qwen3.5:4b", stream: false, think: false });
  });
});

describe("opening the assistant loads the models", () => {
  it("with the same settings a question uses (or it would load twice), and asks nothing", async () => {
    const { f, calls } = fake(() => json({}));
    await warmUp(config, f);
    expect(calls.slice(1)).toEqual([
      { url: `${config.url}/api/generate`, body: { model: "qwen3.5:4b", keep_alive: "30m", options: { num_ctx: 8192 } } },
      { url: `${config.url}/api/embed`, body: { model: "nomic-embed-text", input: [], keep_alive: "30m" } },
    ]);
  });
  it("no model there: nothing happens", async () => {
    await expect(warmUp(config, nobody)).resolves.toBeUndefined();
  });
});

describe("the model is off, broken or slow: the command bot carries on", () => {
  it("not reachable", async () => {
    const t = await think("blue bananas please", null, office(), localModel(config, nobody));
    expect(t).toMatchObject({ engine: "commands", outcome: "not_understood" });
    const how = await think("how do I add a client?", null, office(), localModel(config, nobody));
    expect(how.reply.text).toContain("Press “Add client”");
    expect(how.engine).toBe("commands");
  });
  it("an error or nonsense instead of JSON", async () => {
    for (const bad of [() => new Response("no", { status: 500 }), () => json({ message: { content: "I think you should…" } }), () => json({})]) {
      forgetModelState();
      const t = await think("how do I add a client?", null, office(), localModel(config, fake(bad).f));
      expect(t.reply.text).toContain("Press “Add client”");
      expect(t.engine).toBe("commands");
    }
  });
  it("after a failure it is left alone for a minute, so nobody waits", async () => {
    const { f, calls } = fake(() => new Response("no", { status: 500 }));
    const ai = localModel(config, f);
    await ai.toCommand("one", TODAY);
    const n = calls.length;
    await ai.toCommand("two", TODAY);
    expect(calls.length).toBe(n);
  });
  it("no vectors: searched by words", async () => {
    expect(await embed(config, ["x"], "search_query", nobody)).toBeNull();
    forgetModelState();
    expect(await embed(config, ["x"], "search_query", fake(() => json({ embeddings: [[1, 2, 3]] })).f)).toBeNull(); // the wrong size
  });
});

describe("answers from the guide", () => {
  const docs: Doc[] = GUIDES.flatMap((g) => g.docs).filter((d) => d.heading === "How to add a client");
  it("may put the guide in other words", async () => {
    const { f } = fake({ found: true, answer: "Press “Add client” and fill in the yellow boxes." });
    const t = await think("how do I add a client?", null, office(), localModel(config, f));
    expect(t).toMatchObject({ engine: "model", reply: { text: "Press “Add client” and fill in the yellow boxes." } });
    expect(t.reply.sources?.[0]?.label).toBe("Guide: Clients › How to add a client");
  });
  it("is thrown away when it brings in a number or a button the guide doesn't have", async () => {
    expect(trusted("Press “Add client”.", docs)).toBe(true);
    expect(trusted("Press “Add client”. The penalty is AED 10,000.", docs)).toBe(false);
    expect(trusted("Press “Create company”.", docs)).toBe(false);
    expect(trusted("", docs)).toBe(false);
    const { f } = fake({ found: true, answer: "You have 28 days to add a client." });
    const t = await think("how do I add a client?", null, office(), localModel(config, f));
    expect(t.engine).toBe("commands");
    expect(t.reply.text).not.toContain("28");
  });
  it("is never asked when the guide has nothing: “I don't know”", async () => {
    const { f, calls } = fake({ found: true, answer: "Sure! The rate is 12%." });
    const t = await think("what is the capital gains rate in France?", null, office(), localModel(config, f));
    expect(t.outcome).toBe("no_answer");
    expect(calls).toHaveLength(0);
  });
});

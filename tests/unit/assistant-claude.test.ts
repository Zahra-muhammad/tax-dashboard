import { beforeEach, describe, expect, it, vi } from "vitest";
import { think } from "@/lib/assistant/brain";
import { claudeClient, claudeConfig, claudeModel, DEFAULT_CLAUDE_MODEL, forgetClaudeState, partsFrom, withoutPrivate, type ClaudeConfig } from "@/lib/assistant/claude";
import { ruleDocs } from "@/lib/assistant/knowledge";
import { GUIDES, office, RULES, SADAF, TODAY } from "./assistant-fixtures";

const config: ClaudeConfig = { key: "test-key-not-real", model: DEFAULT_CLAUDE_MODEL };
const blank = { person: null, client: null, service: null, work: null };

type Sent = { url: string; headers: Headers; body: { model: string; system: string; messages: { content: string }[]; fallbacks?: unknown; output_config: { effort: string; format: { type: string } } } };

/** A pretend Anthropic: gives these answers in turn (the last one again and again). Nothing leaves the test. */
function fake(...answers: (unknown | (() => Response))[]) {
  const sent: Sent[] = [];
  const f = (async (url: RequestInfo | URL, init?: RequestInit) => {
    const next = answers[Math.min(sent.length, answers.length - 1)];
    sent.push({ url: String(url), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) as Sent["body"] });
    return typeof next === "function" ? (next as () => Response)() : message(JSON.stringify(next));
  }) as typeof fetch;
  return { sent, ai: (c: ClaudeConfig = config) => claudeModel(c, claudeClient(c, f)) };
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const message = (text: string, stop = "end_turn") =>
  json({ id: "msg_1", type: "message", role: "assistant", model: config.model, content: [{ type: "thinking", thinking: "", signature: "s" }, { type: "text", text }], stop_reason: stop, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } });
const refused = (status: number, type: string, text: string) => () => json({ type: "error", error: { type, message: text } }, status);

beforeEach(() => {
  forgetClaudeState();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("off until FinApt sets its own key", () => {
  it("no key, no Claude; another Claude key on the computer doesn't switch it on", () => {
    expect(claudeConfig({})).toBeNull();
    expect(claudeConfig({ ASSISTANT_API_KEY: "  " })).toBeNull();
    expect(claudeConfig({ ANTHROPIC_API_KEY: "something", ANTHROPIC_AUTH_TOKEN: "else" })).toBeNull();
    expect(claudeConfig({ ASSISTANT_API_KEY: "k" })).toEqual({ key: "k", model: DEFAULT_CLAUDE_MODEL });
    expect(claudeConfig({ ASSISTANT_API_KEY: "k", ASSISTANT_MODEL: "claude-haiku-5-5" })?.model).toBe("claude-haiku-5-5");
  });
});

describe("what is sent", () => {
  it("long numbers and email addresses are taken out; ordinary words, short numbers and amounts stay", () => {
    expect(withoutPrivate("ID 784-1990-1234567-1 of sara@falcon.ae")).toBe("ID [number] of [email]");
    expect(withoutPrivate("TRN 100234567800003, passport N1234567, call +971 50 123 4567")).toBe("TRN [number], passport [number], call [number]");
    expect(withoutPrivate("assign the 3 VAT returns over AED 375,000 to Sadaf by 15 Dec 2026")).toBe("assign the 3 VAT returns over AED 375,000 to Sadaf by 15 Dec 2026");
  });
  it("only the question and our instructions, to Anthropic's own address, with FinApt's key", async () => {
    const { ai, sent } = fake({ intent: "assign", ...blank, person: "sadaf", work: "registrations" });
    await think("could sadaf take over the registrations of 100234567800003 from now on", null, office(), ai());
    expect(sent).toHaveLength(1);
    const call = sent[0]!;
    expect(new URL(call.url).origin).toBe("https://api.anthropic.com");
    expect([call.headers.get("x-api-key"), call.headers.get("authorization")].join(" ")).toContain(config.key);
    expect(call.body.messages).toEqual([{ role: "user", content: "could sadaf take over the registrations of [number] from now on" }]);
    expect(call.body).toMatchObject({ model: "claude-opus-5-5", fallbacks: "default", output_config: { effort: "low", format: { type: "json_schema" } } });
    // no client, colleague or task from the app goes along
    expect(JSON.stringify(call.body)).not.toMatch(/Falcon|Coral|Priya|Malik/);
  });
  it("Haiku is asked without the fallback setting, which it doesn't have", async () => {
    const { ai, sent } = fake({ intent: "unclear", ...blank });
    await ai({ ...config, model: "claude-haiku-5-5" }).toCommand("hm", TODAY);
    expect(sent[0]?.body.fallbacks).toBeUndefined();
  });
});

describe("trusted as little as the local model", () => {
  it("a free sentence becomes one of our commands, which still asks and changes nothing", async () => {
    const { ai } = fake({ intent: "assign", ...blank, person: "sadaf", work: "registrations" });
    const t = await think("could sadaf take over the registrations from now on", null, office(), ai());
    expect(t).toMatchObject({ engine: "model", outcome: "asked", action: null, draft: { personId: SADAF } });
  });
  it("a name nobody typed is dropped", async () => {
    const { ai } = fake({ intent: "assign", ...blank, person: "Priya", work: "VAT returns" });
    expect(await ai().toCommand("could sadaf take the registrations", TODAY)).toMatchObject({ who: null, what: null });
  });
  it("the guide in other words, but never with a number or a button the guide doesn't have", async () => {
    const good = fake({ found: true, answer: "Press “Add client”, then fill in the yellow boxes." });
    expect((await think("how do I add a client?", null, office(), good.ai())).reply.text).toBe("Press “Add client”, then fill in the yellow boxes.");
    const bad = fake({ found: true, answer: "You have 28 days. Press “Create company”." });
    const t = await think("how do I add a client?", null, office(), bad.ai());
    expect(t.engine).toBe("commands");
    expect(t.reply.text).toContain("1. Press “Add client”.");
  });
  it("is not asked when our own patterns understand", async () => {
    const { ai, sent } = fake({});
    await think("what's overdue", null, office(), ai());
    expect(sent).toHaveLength(0);
  });
});

describe("finding the right part when the question uses other words", () => {
  const docs = [...GUIDES.flatMap((g) => g.docs), ...ruleDocs(RULES, TODAY)];
  const add = docs.findIndex((d) => d.heading === "How to add a client") + 1;

  it("points at a part of the guide, which is then the only thing answered from", async () => {
    const { ai, sent } = fake({ parts: [add] }, { found: true, answer: "Press “Add client”." });
    const t = await think("how do I onboard a new customer?", null, office(), ai());
    expect(t).toMatchObject({ engine: "model", outcome: "answered", reply: { text: "Press “Add client”." } });
    expect(t.reply.sources?.[0]?.label).toBe("Guide: Clients › How to add a client");
    // headings only in the first question, never what the rules say
    expect(sent[0]?.body.messages[0]?.content).not.toContain("375,000");
  });
  it("nothing fits: “I don't know”, never something of its own", async () => {
    const { ai } = fake({ parts: [] });
    expect((await think("what is the capital gains rate in France?", null, office(), ai())).outcome).toBe("no_answer");
  });
  it("numbers that don't exist are ignored, and guide and tax rules are never mixed", () => {
    expect(partsFrom([0, -1, 999, 1.5], docs)).toEqual([]);
    expect(partsFrom([add, add, docs.length], docs).map((d) => d.heading)).toEqual(["How to add a client"]);
  });
});

describe("no key, no credit, down or refused: the command bot carries on", () => {
  it.each([
    ["a wrong key", refused(401, "authentication_error", "invalid x-api-key"), "was refused"],
    ["no credit", refused(400, "invalid_request_error", "Your credit balance is too low to access the Anthropic API."), "no credit left"],
    ["a wrong model name", refused(404, "not_found_error", "model: x"), "ASSISTANT_MODEL"],
  ])("%s: says why in the log, never the question, and waits a minute", async (_name, answer, why) => {
    const { ai, sent } = fake(answer);
    const model = ai();
    const t = await think("how do I add a client?", null, office(), model);
    expect(t).toMatchObject({ engine: "commands" });
    expect(t.reply.text).toContain("Press “Add client”");
    const log = vi.mocked(console.error).mock.calls.flat().join(" ");
    expect(log).toContain(why);
    expect(log).not.toContain("add a client");
    expect(log).not.toContain(config.key);
    const n = sent.length;
    await model.toCommand("something else", TODAY);
    expect(sent.length).toBe(n);
  });
  it("a refusal, a cut-off answer or nonsense counts as no answer", async () => {
    for (const odd of [() => message("", "refusal"), () => message('{"found": true, "ans', "max_tokens"), () => message("Sure! Here you go")]) {
      forgetClaudeState();
      const t = await think("how do I add a client?", null, office(), fake(odd).ai());
      expect(t.engine).toBe("commands");
      expect(t.reply.text).toContain("Press “Add client”");
    }
  });
});

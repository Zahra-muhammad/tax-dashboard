import { beforeEach, describe, expect, it, vi } from "vitest";
import { ask } from "@/lib/assistant/ask";
import { chat, type Earlier } from "@/lib/assistant/chat";
import { aboutWork, checkLinks, unknownFigures } from "@/lib/assistant/check";
import { claudeClient, claudeConfig, DEFAULT_CLAUDE_MODEL, whyNot, withoutPrivate, type ClaudeConfig } from "@/lib/assistant/claude";
import { blocks, inline } from "@/lib/assistant/format";
import { actionSchema, replySchema } from "@/lib/assistant/types";
import { isoDate } from "@/lib/tax-rules/dates";
import { CORAL, FALCON, office, PRIYA, SADAF, T } from "./assistant-fixtures";

const config: ClaudeConfig = { key: "test-key-not-real", model: DEFAULT_CLAUDE_MODEL };

interface Sent {
  url: string;
  headers: Headers;
  body: { model: string; system: { text: string }[]; messages: { role: string; content: unknown }[]; tools: { name: string }[]; fallbacks?: unknown; tool_choice?: { type: string }; output_config: { effort: string } };
}
type Answer = string | { use: string; input: unknown }[] | (() => Response);

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const message = (content: unknown[], stop: string) =>
  json({ id: "msg_1", type: "message", role: "assistant", model: config.model, content: [{ type: "thinking", thinking: "", signature: "s" }, ...content], stop_reason: stop, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } });

/** A pretend Anthropic: gives these answers in turn (the last one again and again). Nothing leaves the test. */
function fake(...answers: Answer[]) {
  const sent: Sent[] = [];
  const f = (async (url: RequestInfo | URL, init?: RequestInit) => {
    const next = answers[Math.min(sent.length, answers.length - 1)]!;
    sent.push({ url: String(url), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) as Sent["body"] });
    if (typeof next === "function") return next();
    if (typeof next === "string") return message([{ type: "text", text: next }], "end_turn");
    return message(next.map((c, i) => ({ type: "tool_use", id: `t${sent.length}_${i}`, name: c.use, input: c.input })), "tool_use");
  }) as typeof fetch;
  const say = (text: string, over: { data?: ReturnType<typeof office>; earlier?: Earlier[]; config?: ClaudeConfig; onStep?: (s: string) => void } = {}) =>
    chat({ text, earlier: over.earlier ?? [], data: over.data ?? office(), config: over.config ?? config, client: claudeClient(over.config ?? config, f), onStep: over.onStep });
  return { sent, say };
}
const r8 = (id: string) => id.slice(-8);
const find = (words: string | null, status = "open", person: string | null = null) => ({ use: "find_tasks", input: { words, status, person } });
const given = (s: Sent | undefined) => JSON.stringify(s?.body.messages);

beforeEach(() => {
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
  it("long numbers and email addresses are taken out; dates, short numbers and amounts stay", () => {
    expect(withoutPrivate("ID 784-1990-1234567-1 of sara@falcon.ae")).toBe("ID [number] of [email]");
    expect(withoutPrivate("TRN 100234567800003, passport N1234567, call +971 50 123 4567")).toBe("TRN [number], passport [number], call [number]");
    expect(withoutPrivate("assign the 3 VAT returns over AED 375,000 to Sadaf by 15 Dec 2026")).toBe("assign the 3 VAT returns over AED 375,000 to Sadaf by 15 Dec 2026");
    expect(withoutPrivate("by 2026-12-16, or 16-12-2026, or 16.12.2026")).toBe("by 2026-12-16, or 16-12-2026, or 16.12.2026");
  });

  it("goes to Anthropic's own address with FinApt's key, and carries the chat so far", async () => {
    const { sent, say } = fake("It is with Sadaf.");
    const earlier: Earlier[] = [
      { question: "show Falcon, TRN 100234567800003", reply: { text: `[VAT return](/tasks/${T.vatReturnFalcon}) is open.`, by: "claude" }, outcome: "answered", result: null },
      { question: "give it to Priya Nair", reply: { text: "Here is the card.", by: "claude", card: { title: "Assign 1 task to Priya Nair", lines: ["VAT return"], warnings: [] } }, outcome: "cancelled", result: null },
    ];
    await say("who has it now?", { earlier });
    const call = sent[0]!;
    expect(new URL(call.url).origin).toBe("https://api.anthropic.com");
    expect([call.headers.get("x-api-key"), call.headers.get("authorization")].join(" ")).toContain(config.key);
    expect(call.body).toMatchObject({ model: "claude-opus-5-5", fallbacks: "default" });
    expect(call.body.messages.map((m) => m.role)).toEqual(["user", "assistant", "user", "assistant", "user"]);
    expect(call.body.messages[0]?.content).toBe("show Falcon, TRN [number]");
    expect(call.body.messages[1]?.content).toBe(`[VAT return](task:${r8(T.vatReturnFalcon)}) is open.`);
    // it knows its card was not confirmed, what day it is, and who is asking
    expect(call.body.messages[4]?.content).toMatch(/Today is Thursday 10 Dec 2026[\s\S]*Hana Head \(Head of department\)[\s\S]*was not confirmed[\s\S]*who has it now\?$/);
  });

  it("a chat from another day can be picked up again: it knows when that was", async () => {
    const { sent, say } = fake("Yes.");
    const old = { reply: { text: "Two tasks.", by: "claude" as const }, outcome: "answered" as const, result: null };
    await say("and now?", { earlier: [{ ...old, question: "what is due?", day: isoDate("2026-12-08") }, { ...old, question: "and for me?", day: isoDate("2026-12-10") }] });
    const [first, , second] = sent[0]!.body.messages;
    expect(first?.content).toBe("<note>Asked on 8 Dec 2026. Things may have changed since.</note>\nwhat is due?");
    expect(second?.content).toBe("and for me?"); // today
  });

  it("knows the page: “this client” is the one on the screen", async () => {
    const { sent, say } = fake("Fine.");
    await say("what is open for this client?", { data: office("head", `/clients/${CORAL}`) });
    expect(given(sent[0])).toContain(`Coral Bay Foods LLC” (client id ${r8(CORAL)})`);
  });

  it("Haiku is asked without the fallback setting, which it doesn't have", async () => {
    const { sent, say } = fake("Hello!");
    await say("hi", { config: { ...config, model: "claude-haiku-5-5" } });
    expect(sent[0]?.body.fallbacks).toBeUndefined();
  });
});

describe("a conversation", () => {
  it("looks things up, says what it is doing, and answers in its own words with real links", async () => {
    const { sent, say } = fake([find("Falcon VAT return")], `Sadaf has [Falcon's VAT return](task:${r8(T.vatReturnFalcon)}), due 28 Dec 2026. See [Payments](/payments).`);
    const steps: string[] = [];
    const t = await say("where is falcon's vat return", { onStep: (s) => steps.push(s) });
    expect(t).toMatchObject({ engine: "model", outcome: "answered", action: null, draft: null, understood: { looked_at: "find tasks" } });
    expect(t.reply.text).toBe(`Sadaf has [Falcon's VAT return](/tasks/${T.vatReturnFalcon}), due 28 Dec 2026. See [Payments](/payments).`);
    expect(steps).toEqual(["Looking at the tasks…", "Writing…"]);
    expect(given(sent[1])).toContain("legal deadline 28 Dec 2026 (18 days left)");
    expect(replySchema.safeParse(t.reply).success).toBe(true);
  });

  it("sees what is missing on a task's checklist", async () => {
    const { sent, say } = fake([{ use: "task_details", input: { task_id: r8(T.ctRegCoral) } }], "We still need the bank statements.");
    await say("what are we waiting for from coral?");
    expect(given(sent[1])).toMatch(/Still missing \(2\):\\n- Bank statements\\n- Company stamp \(optional\)/);
  });

  it("sees which returns repeat by themselves", async () => {
    const { sent, say } = fake([{ use: "open_client", input: { name: "coral" } }], "The next VAT return comes by itself on 1 Mar 2027.");
    await say("does coral's vat return repeat?");
    expect(given(sent[1])).toContain("VAT-2.4 VAT Return Preparation & Filing, quarterly: next task on 1 Mar 2027 (81 days left)");
  });

  it("a card straight away, with the same checks as the screens; nothing is changed", async () => {
    const { say } = fake(
      [{ use: "prepare_assignment", input: { task_ids: [r8(T.ctRegCoral), r8(T.vatReturnCoral)], person: "sadaf", finish_by: "2026-12-18", priority: "high", note: null } }],
      "Here is the card.",
    );
    const t = await say("give coral's registration and vat return to sadaf by friday next week, high priority");
    expect(t.outcome).toBe("proposed");
    expect(actionSchema.parse(t.action)).toEqual({ type: "assign", taskIds: [T.ctRegCoral, T.vatReturnCoral], personId: SADAF, personName: "Sadaf Malik", dueOn: "2026-12-18", priority: "high", note: null });
    expect(t.reply.card).toMatchObject({ title: "Assign 2 tasks to Sadaf Malik" });
  });

  it("one card per answer, only open tasks, and no date in the past", async () => {
    const card = (over: object) => ({ use: "prepare_assignment", input: { task_ids: [r8(T.ctRegFalcon)], person: "Sadaf", finish_by: null, priority: null, note: null, ...over } });
    const { sent, say } = fake([card({ finish_by: "2026-12-01" }), card({ task_ids: [r8(T.done)] }), card({}), card({ person: "Priya Nair" })], "Here it is.");
    const t = await say("give falcon's registration to sadaf");
    expect(t.action).toMatchObject({ personName: "Sadaf Malik" });
    const back = given(sent[1]);
    expect(back).toContain("is in the past");
    expect(back).toContain(`No open task has the id ${r8(T.done)}`);
    expect(back).toContain("already a card in this answer");
  });

  it("Staff can't assign, whatever Claude tries", async () => {
    const { sent, say } = fake([{ use: "prepare_assignment", input: { task_ids: [r8(T.ctRegFalcon)], person: "Priya Nair", finish_by: null, priority: null, note: null } }], "Only the Head can do that.");
    const t = await say("give falcon's registration to priya nair", { data: office("staff") });
    expect(t).toMatchObject({ outcome: "refused", action: null });
    expect(t.reply.card).toBeUndefined();
    expect(given(sent[1])).toContain("Only the Head of department or an Admin");
  });

  it("two people with the same name: the choice comes back to be asked", async () => {
    const { sent, say } = fake([{ use: "prepare_reminder", input: { task_ids: [r8(T.ctRegCoral)], person: "Priya", note: null } }], "Which Priya: Priya Nair or Priya Shah?");
    expect(await say("remind priya about coral")).toMatchObject({ outcome: "asked", action: null });
    expect(given(sent[1])).toContain("Priya Shah");
  });

  it("a new task asks for the date the deadline is counted from", async () => {
    const input = { client: "Coral Bay", service: "VAT return", date: null, date_unknown: false, person: "me" };
    const { sent, say } = fake([{ use: "prepare_new_task", input }], [{ use: "prepare_new_task", input: { ...input, date: "2026-11-30" } }], "Please check the card.");
    const t = await say("new vat return task for coral bay, period ended 30 November");
    expect(given(sent[1])).toContain("What is the last day of the VAT period?");
    expect(t.action).toMatchObject({ type: "create_task", clientId: CORAL, periodEnd: "2026-11-30" });
  });

  it("Staff see only their own numbers in the team's workload", async () => {
    const { sent, say } = fake([{ use: "team_workload", input: {} }], "You have one open task.");
    await say("who has the least work", { data: office("staff") });
    expect(given(sent[1])).toContain("Sadaf Malik (Staff)");
    expect(given(sent[1])).not.toContain("Priya Nair (Staff)");
  });
});

describe("what it writes is checked before anyone sees it", () => {
  it("a tax rule is marked with its source and shown word for word", async () => {
    const { say } = fake([{ use: "look_up", input: { question: "VAT late registration penalty" } }], "The penalty is AED 10,000 [S1].");
    const t = await say("what is the fine for late vat registration");
    expect(t.reply.text).toBe("The penalty is AED 10,000.");
    expect(t.reply.quotes?.[0]).toMatchObject({ label: "Tax rule: VAT late registration penalty" });
    expect(t.reply.quotes?.[0]?.text).toContain("AED 10,000");
  });

  it("a rule whose figure is used is shown even when the mark was forgotten", async () => {
    const { say } = fake([{ use: "look_up", input: { question: "VAT late registration penalty" } }], "The penalty is AED 10,000.");
    expect((await say("fine for late vat registration")).reply.quotes?.map((q) => q.label)).toContain("Tax rule: VAT late registration penalty");
  });

  it("no extra rule is added when the marked one has the figure", async () => {
    const { say } = fake([{ use: "look_up", input: { question: "VAT late registration penalty threshold" } }], "The penalty is AED 10,000 [S1].");
    expect((await say("fine for late vat registration")).reply.quotes).toHaveLength(1);
  });

  it("a figure nobody looked up is sent back once; the second answer is used", async () => {
    const { sent, say } = fake([{ use: "look_up", input: { question: "VAT late registration penalty" } }], "The penalty is AED 25,000 [S1].", "The penalty is AED 10,000 [S1].");
    expect((await say("fine for late vat registration")).reply.text).toBe("The penalty is AED 10,000.");
    expect(given(sent[2])).toContain("figures that are not in anything you looked up: AED 25,000");
  });

  it("twice a figure nobody looked up: the original text instead, never the answer", async () => {
    const { say } = fake([{ use: "look_up", input: { question: "VAT late registration penalty" } }], "The penalty is AED 25,000.");
    const t = await say("fine for late vat registration");
    expect(JSON.stringify(t.reply)).not.toContain("25,000");
    expect(t.reply.quotes?.length).toBeGreaterThan(0);
  });

  it("general help isn't held back, but anything that could be tax or work still is", async () => {
    const cake = fake("Keep it in the fridge for 2 days.");
    expect((await cake.say("how long does a cake keep?")).reply.text).toBe("Keep it in the fridge for 2 days.");
    expect(cake.sent).toHaveLength(1);
    // the same kind of figure, with a tax word in the question, the answer or the question before
    for (const [question, answer, before] of [
      ["how long do I have to register?", "You have 30 days.", ""],
      ["how long do I have?", "You have 30 days to file the return.", ""],
      ["how long do I have?", "You have 30 days.", "what is the VAT deadline?"],
      ["كم المدة؟", "You have 30 days.", ""],
    ] as const) {
      const { sent, say } = fake(answer);
      const t = await say(question, { earlier: before ? [{ question: before, reply: { text: "Let me see." }, outcome: "answered", result: null }] : [] });
      expect(t.reply.text, question).not.toContain("30 days");
      expect(sent, question).toHaveLength(2);
    }
    expect(aboutWork("a birthday message for a friend")).toBe(false);
  });

  it("figures: amounts, percentages, lengths of time and dates; names and counts are free", () => {
    const known = ["The limit is AED 375,000. The rate is 9%. File within 28 days, by 2026-12-28."];
    expect(unknownFigures("Above AED 375,000 it is 9%. You have 28 days, until 28 December.", known)).toEqual([]);
    expect(unknownFigures("AED 0.375 million is the limit; 12 tasks are open.", known)).toEqual([]);
    expect(unknownFigures("It is 5%, AED 1 million, 30 days, by 3 Jan.", known)).toEqual(["AED 1 million", "5%", "30 days", "3 Jan"]);
    expect(unknownFigures("[VAT](/tasks?due_to=2027-03-01) is open in Dec 2026.", known)).toEqual([]);
  });

  it("links only to this app, and only to things that exist", async () => {
    const { say } = fake(`[Falcon](client:${r8(FALCON)}), [a ghost](task:99999999), [evil](https://example.com/x), [also](//example.com), ![pic](https://example.com/p.png), [rules](/settings/secret)`);
    expect((await say("links")).reply.text).toBe(`[Falcon](/clients/${FALCON}), a ghost, evil, also, pic, rules`);
    expect(checkLinks("[x](javascript:alert(1))", () => null)).not.toContain("javascript:alert(1))](");
  });

  it("“I don't know” is logged as such", async () => {
    const { say } = fake("[unknown] I don't know – please ask the tax team.");
    expect(await say("capital gains rate in France?")).toMatchObject({ outcome: "no_answer", reply: { text: "I don't know – please ask the tax team." } });
  });

  it("stops looking things up after a few rounds", async () => {
    const { sent, say } = fake([find(null)]);
    await expect(say("loop")).rejects.toThrow("kept looking things up");
    expect(sent.at(-1)?.body.tool_choice).toEqual({ type: "none" });
  });
});

describe("no key, no credit, down or refused: the reason in plain words", () => {
  const refused = (status: number, type: string, text: string) => () => json({ type: "error", error: { type, message: text } }, status);
  it.each([
    ["a wrong key", refused(401, "authentication_error", "invalid x-api-key"), "was refused"],
    ["no credit", refused(400, "invalid_request_error", "Your credit balance is too low to access the Anthropic API."), "no credit left"],
    ["a wrong model name", refused(404, "not_found_error", "model: x"), "ASSISTANT_MODEL"],
    ["a refusal", () => message([], "refusal"), "declined"],
    ["a cut-off answer", () => message([{ type: "text", text: "The" }], "max_tokens"), "cut off"],
  ])("%s", async (_name, answer, why) => {
    const error = await fake(answer).say("a private question").then(() => null, (e: unknown) => e);
    expect(whyNot(error)).toContain(why);
    expect(whyNot(error)).not.toContain("private");
  });
});

describe("showing an answer", () => {
  it("lines, lists, bold and our own links; anything else stays text", () => {
    expect(blocks("Two things:\n- **First**: [Falcon](/clients/1)\n- Second\n\nThat is all.\nReally.")).toEqual([
      { kind: "text", lines: [[{ kind: "text", text: "Two things:" }]] },
      { kind: "list", numbered: false, start: 1, items: [[{ kind: "bold", text: "First" }, { kind: "text", text: ": " }, { kind: "link", text: "Falcon", href: "/clients/1" }], [{ kind: "text", text: "Second" }]] },
      { kind: "text", lines: [[{ kind: "text", text: "That is all." }], [{ kind: "text", text: "Really." }]] },
    ]);
    expect(blocks("Copy this:\n---\nDear team,\n***")).toEqual(["Copy this:", "Dear team,"].map((text) => ({ kind: "text", lines: [[{ kind: "text", text }]] })));
    expect(blocks("1. Open\n2. Press")).toMatchObject([{ kind: "list", numbered: true, items: { length: 2 } }]);
    expect(inline("[x](https://evil.example) <b>hi</b> [y](//evil.example)").every((i) => i.kind === "text")).toBe(true);
  });

  it("reads the lines from the server as they come, also cut in the middle", async () => {
    const turn = { id: PRIYA, question: "q", reply: { text: "a" }, outcome: "answered", after: null, at: "" };
    const pieces = ['{"step":"Looking', ' at the tasks…"}\n{"turn":', `${JSON.stringify(turn)}}\n`];
    const body = new ReadableStream({ start: (c) => (pieces.forEach((p) => c.enqueue(new TextEncoder().encode(p))), c.close()) });
    const steps: string[] = [];
    const f = (async () => new Response(body, { headers: { "content-type": "application/x-ndjson" } })) as unknown as typeof fetch;
    expect(await ask({ text: "q", path: "/", chat: null }, (s) => steps.push(s), f)).toEqual({ turn });
    expect(steps).toEqual(["Looking at the tasks…"]);
    const login = (async () => new Response("<html>", { headers: { "content-type": "text/html" } })) as unknown as typeof fetch;
    await expect(ask({ text: "q", path: "/", chat: null }, () => undefined, login)).rejects.toThrow();
  });
});

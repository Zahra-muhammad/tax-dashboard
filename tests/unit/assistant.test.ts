import { describe, expect, it } from "vitest";
import { think, type Thought } from "@/lib/assistant/brain";
import { guideFor, parseGuide, pickAnswer, ruleDocs, search } from "@/lib/assistant/knowledge";
import { matchNames, typos } from "@/lib/assistant/match";
import { parseAnswer, parseCommand, readDate } from "@/lib/assistant/parse";
import { actionSchema, draftSchema, replySchema, UNKNOWN_ANSWER } from "@/lib/assistant/types";
import { isoDate } from "@/lib/tax-rules/dates";
import type { Role } from "@/lib/auth/permissions";
import { CORAL, FALCON, GUIDES, HEAD, office, PRIYA, PRIYA_2, RULES, SADAF, T, TODAY } from "./assistant-fixtures";

const cmd = (s: string) => parseCommand(s, TODAY);

describe("reading a command", () => {
  it("assign … to …, with a date, a priority and a note anywhere in it", () => {
    expect(cmd("assign registration work to Sadaf")).toMatchObject({ intent: "assign", what: "registration work", who: "Sadaf", dueKnown: false });
    expect(cmd("Please can you assign all VAT returns to priya by 15 Dec, urgent, note: start with Falcon")).toMatchObject({
      intent: "assign", what: "all VAT returns", who: "priya", due: "2026-12-15", dueKnown: true, priority: "urgent", note: "start with Falcon",
    });
    expect(cmd("give the Coral Bay CT registration to Sadaf with no date")).toMatchObject({ intent: "assign", what: "the Coral Bay CT registration", who: "Sadaf", due: null, dueKnown: true });
    expect(cmd("Assign work")).toMatchObject({ intent: "assign", what: null, who: null });
    expect(cmd("assign work to Sadaf")).toMatchObject({ intent: "assign", what: null, who: "Sadaf" });
    expect(cmd("assign this to me")).toMatchObject({ intent: "assign", what: "this", who: "me" });
  });

  it("a date that has passed is asked about, never moved", () => {
    expect(cmd("assign VAT returns to Sadaf by 1/12/2026")).toMatchObject({ due: null, dueKnown: false, badDate: "1/12/2026" });
    expect(readDate("9 Jan", TODAY)).toBe("2027-01-09"); // no year: the next 9 January
    expect(readDate("Friday", TODAY)).toBe("2026-12-11");
    expect(readDate("Thursday", TODAY)).toBe("2026-12-17"); // today is a Thursday
    expect(readDate("in 3 days", TODAY)).toBe("2026-12-13");
    expect(readDate("30 Feb", TODAY)).toBeNull();
  });

  it.each([
    ["What's overdue", { intent: "overdue", who: null, week: false }],
    ["what is overdue this week?", { intent: "overdue", who: null, week: true }],
    ["show overdue work of Priya", { intent: "overdue", who: "Priya" }],
    ["what is due this week", { intent: "due_week", who: null }],
    ["my tasks", { intent: "my_tasks" }],
    ["show my notifications", { intent: "notifications" }],
    ["who has the least work", { intent: "workload", who: null }],
    ["show workload of Sadaf", { intent: "workload", who: "Sadaf" }],
    ["show client Falcon", { intent: "show_client", client: "Falcon" }],
    ["Find client", { intent: "show_client", client: null }],
    ["find VAT return Coral", { intent: "find_task", what: "VAT return Coral" }],
    ["show Falcon Tech", { intent: "find_any", what: "Falcon Tech" }],
    ["remind Priya about the Coral registration", { intent: "remind", who: "Priya", what: "the Coral registration" }],
    ["remind Priya about Falcon, note: the client called", { intent: "remind", who: "Priya", what: "Falcon", note: "the client called" }],
    ["create a VAT return task for Coral Bay", { intent: "create_task", service: "VAT return", client: "Coral Bay", who: null }],
    ["create CT registration task for Falcon Tech and assign it to Sadaf", { intent: "create_task", service: "CT registration", client: "Falcon Tech", who: "Sadaf" }],
    ["How do I…", { intent: "how_to", question: null }],
    ["how do I add a client?", { intent: "how_to", question: "how do I add a client" }],
    ["what is the VAT registration threshold", { intent: "how_to" }],
    ["what is the penalty for late registration", { intent: "how_to" }],
    ["Help with this page", { intent: "help_page" }],
    ["cancel", { intent: "cancel" }],
    ["file the VAT return of Falcon", { intent: "blocked" }],
    ["delete the client Falcon", { intent: "blocked" }],
    ["send the draft to the client", { intent: "blocked" }],
    ["remind the client about documents", { intent: "blocked" }],
    ["change the VAT rate to 6%", { intent: "blocked" }],
    ["add a client", { intent: "blocked" }],
  ])("%s", (text, expected) => {
    expect(cmd(text)).toMatchObject(expected);
  });

  it("anything else is not understood (null), never guessed", () => {
    for (const s of ["", "blue bananas", "Falcon", "ok then", "Sadaf"]) expect(cmd(s)).toBeNull();
  });

  it("answers: all, numbers, ranges, a date, a note", () => {
    expect(parseAnswer("all", TODAY)).toMatchObject({ all: true, numbers: [] });
    expect(parseAnswer("1, 3", TODAY)).toMatchObject({ all: false, numbers: [1, 3] });
    expect(parseAnswer("2-4 and 6", TODAY)).toMatchObject({ numbers: [2, 3, 4, 6] });
    expect(parseAnswer("1 and 2 by 15 Dec, note: urgent one", TODAY)).toMatchObject({ numbers: [1, 2], due: "2026-12-15", note: "urgent one" });
    expect(parseAnswer("15 Dec", TODAY)).toMatchObject({ numbers: [], due: "2026-12-15", dueKnown: true });
    expect(parseAnswer("16/12", TODAY)).toMatchObject({ numbers: [], due: "2026-12-16" });
    expect(parseAnswer("no date", TODAY)).toMatchObject({ due: null, dueKnown: true });
  });
});

describe("finding names", () => {
  const people = ["Sadaf Malik", "Priya Nair", "Priya Shah"];
  it("accepts small spelling mistakes and any capitals, and gives back every match", () => {
    for (const s of ["Sadaf", "sadaf", "Sadf", "SADAF MALIK", "sadaf's"]) expect(matchNames(s, people, (p) => [p]), s).toEqual(["Sadaf Malik"]);
    expect(matchNames("Priya", people, (p) => [p])).toHaveLength(2);
    expect(matchNames("priya nair", people, (p) => [p])).toEqual(["Priya Nair"]);
    expect(matchNames("Omar", people, (p) => [p])).toEqual([]);
  });
  it("registration never matches deregistration", () => {
    expect(matchNames("registration", ["CT Deregistration", "CT Registration"], (p) => [p])).toEqual(["CT Registration"]);
  });
  it("counts a swapped pair of letters as one mistake", () => {
    expect(typos("sadfa", "sadaf")).toBe(1);
    expect(typos("coral", "falcon")).toBeGreaterThan(2);
  });
});

/** A conversation: each line is typed in turn; gives back every answer. */
async function chat(lines: string[], role: Role = "head", path = "/dashboard"): Promise<Thought[]> {
  const out: Thought[] = [];
  for (const line of lines) {
    const t = await think(line, out.at(-1)?.draft ?? null, office(role, path));
    // everything is saved and read back: it must survive that
    replySchema.parse(JSON.parse(JSON.stringify(t.reply)));
    if (t.draft) draftSchema.parse(JSON.parse(JSON.stringify(t.draft)));
    if (t.action) actionSchema.parse(JSON.parse(JSON.stringify(t.action)));
    expect(t.action === null, "a change is only ever offered on a Confirm card").toBe(t.outcome !== "proposed");
    out.push(t);
  }
  return out;
}
const last = (t: Thought[]) => t.at(-1)!;

describe("assigning work", () => {
  it("the brief's example: lists the tasks, asks which, asks for a date, then shows the card", async () => {
    const t = await chat(["assign registration work to Sadaf", "1, 2", "15 Dec"]);
    expect(t[0]).toMatchObject({ outcome: "asked", reply: { numbered: true } });
    // soonest deadline first; the finished task and the deregistration are not in it
    expect(t[0]?.reply.list?.map((l) => l.label)).toEqual(["CT Registration – Coral Bay Foods LLC", "CT Registration – Falcon Tech LLC", "VAT Registration – Falcon Trading FZE"]);
    expect(t[0]?.reply.list?.[1]?.detail).toBe("due 15 Dec 2026 · not assigned");
    expect(t[0]?.reply.text).toContain("Which ones should go to Sadaf Malik?");
    expect(t[1]).toMatchObject({ outcome: "asked" });
    expect(t[1]?.reply.text).toContain("By when");
    expect(last(t)).toMatchObject({
      outcome: "proposed",
      action: { type: "assign", taskIds: [T.ctRegCoral, T.ctRegFalcon], personId: SADAF, dueOn: "2026-12-15", note: null, priority: null },
      reply: { card: { title: "Assign 2 tasks to Sadaf Malik" } },
    });
  });

  it("everything in one sentence goes straight to the card", async () => {
    const t = last(await chat(["assign all VAT registration work to sadf by 18 Dec, high priority, note: call them first"]));
    expect(t.action).toMatchObject({ taskIds: [T.vatRegTrading], personId: SADAF, dueOn: "2026-12-18", priority: "high", note: "call them first" });
    expect(t.reply.card?.lines.join("\n")).toContain("now with Priya Nair");
  });

  it("two people with the same name: asks who, and takes the number", async () => {
    const t = await chat(["assign VAT return Coral to Priya", "2", "no date"]);
    expect(t[0]).toMatchObject({ outcome: "asked", draft: { asking: "person" } });
    expect(t[0]?.reply.list?.map((l) => l.label)).toEqual(["Priya Nair", "Priya Shah"]);
    expect(last(t).action).toMatchObject({ personId: PRIYA_2, taskIds: [T.vatReturnCoral], dueOn: null });
  });

  it("asks for whatever is missing", async () => {
    const t = await chat(["Assign work", "VAT returns", "Sadaf", "no date"]);
    expect(t.map((x) => x.draft?.asking)).toEqual(["what", "who", "due", "confirm"]);
    // one of the two returns is already with Sadaf
    expect(last(t).action).toMatchObject({ taskIds: [T.vatReturnCoral] });
  });

  it("names a word that fits no task, and asks again", async () => {
    const t = last(await chat(["assign unicorn work to Sadaf"]));
    expect(t).toMatchObject({ outcome: "asked", draft: { asking: "what", what: null } });
    expect(t.reply.text).toContain("“unicorn”");
  });

  it("refuses a number that isn't in the list, and a date that has passed", async () => {
    const t = await chat(["assign registration work to Sadaf", "9", "all", "1 Dec 2026"]);
    expect(t[1]?.reply.text).toContain("from 1 to 3");
    expect(last(t).outcome).toBe("asked");
    expect(last(t).reply.text).toContain("in the past");
  });

  it("“this task” is the task on the page", async () => {
    const t = last(await chat(["assign this to Sadaf with no date"], "head", `/tasks/${T.ctRegCoral}`));
    expect(t.action).toMatchObject({ taskIds: [T.ctRegCoral], personId: SADAF });
  });

  it("typing “yes” is not enough; a new date or note changes the card", async () => {
    const t = await chat(["assign all VAT registration work to Sadaf with no date", "yes", "by 16 Dec"]);
    expect(t[1]).toMatchObject({ outcome: "proposed" });
    expect(t[1]?.reply.text).toContain("press the Confirm button");
    expect(last(t).action).toMatchObject({ dueOn: "2026-12-16" });
  });

  it("warns when the date is after the legal deadline", async () => {
    const t = last(await chat(["assign CT registration Falcon to Sadaf by 18 Dec"]));
    expect(t.reply.card?.warnings.join(" ")).toContain("after the legal deadline");
  });

  it("cancel stops it", async () => {
    const t = await chat(["assign registration work to Sadaf", "cancel"]);
    expect(last(t)).toMatchObject({ outcome: "cancelled", draft: null, action: null });
  });

  it("Staff can't assign through it, just as on the screens", async () => {
    const t = last(await chat(["assign all registration work to Sadaf with no date"], "staff"));
    expect(t).toMatchObject({ outcome: "refused", action: null, draft: null });
    expect(t.reply.text).toContain("Only the Head of department or an Admin");
  });
});

describe("reminders and new tasks", () => {
  it("reminds a colleague about their own task, after Confirm", async () => {
    const t = last(await chat(["remind Priya Nair about registration", "2"], "staff"));
    expect(t).toMatchObject({ outcome: "proposed", action: { type: "remind", personId: PRIYA, taskIds: [T.vatRegTrading] } });
  });
  it("never sends anything to a client", async () => {
    const t = last(await chat(["remind Falcon Tech about documents"]));
    expect(t).toMatchObject({ outcome: "refused", action: null });
    expect(t.reply.text).toContain("never send anything to clients");
  });
  it("only reminds about a task", async () => {
    expect(last(await chat(["remind Sadaf about lunch"])).reply.text).toContain("only remind people about a task");
  });

  it("creates a task: asks which client and the period end, shows the deadline from the rules", async () => {
    const t = await chat(["create a VAT return task for Falcon", "1", "30 Sep", "30 Sep 2026", "Sadaf"]);
    expect(t.map((x) => x.draft?.asking)).toEqual(["client", "date", "date", "who", "confirm"]);
    expect(t[2]?.reply.text).toContain("Which year?");
    expect(last(t).action).toMatchObject({ type: "create_task", clientId: FALCON, periodEnd: "2026-09-30", eventDate: null, personId: SADAF });
    expect(last(t).reply.card?.lines).toContain("Legal deadline: 28 Oct 2026");
    expect(last(t).reply.card?.warnings[0]).toContain("already has an open task");
  });
  it("a Staff member's new task is always their own", async () => {
    const t = last(await chat(["create VAT health check task for Coral and assign it to Priya Nair"], "staff"));
    expect(t.action).toMatchObject({ type: "create_task", clientId: CORAL, personId: SADAF });
  });
  it("no task for a service on hold", async () => {
    expect(last(await chat(["create DMTT advisory task for Coral"]))).toMatchObject({ outcome: "refused", action: null });
  });
});

describe("looking things up", () => {
  it("what's overdue, for everyone and for one person, with the same count as the list", async () => {
    const t = last(await chat(["What's overdue"]));
    expect(t.reply.text).toBe("1 task is overdue.");
    expect(t.reply.links?.[0]?.href).toBe("/tasks?filter=overdue");
    expect(last(await chat(["overdue work of Sadaf"])).reply.text).toBe("Nothing is overdue for Sadaf Malik.");
    expect(last(await chat(["what's overdue for Priya"])).reply.options?.map((o) => o.label)).toEqual(["Priya Nair", "Priya Shah"]);
  });
  it("a client: one match opens it, two matches ask", async () => {
    expect(last(await chat(["show Coral"])).reply.links?.[0]).toEqual({ label: "Open Coral Bay Foods LLC", href: `/clients/${CORAL}` });
    const t = await chat(["show client Falcon", "1"]);
    expect(t[0]).toMatchObject({ outcome: "asked", draft: { asking: "client" } });
    expect(last(t).reply.links?.[0]?.href).toBe(`/clients/${FALCON}`);
  });
  it("a page by its name", async () => {
    expect(last(await chat(["open payments"])).reply.links).toEqual([{ label: "Open Payments", href: "/payments" }]);
  });
  it("when a client's return is due comes from the task", async () => {
    const t = last(await chat(["when is the Coral Bay VAT return due?"]));
    expect(t.reply.list?.[0]).toMatchObject({ label: "VAT Return Preparation & Filing – Coral Bay Foods LLC · Sep–Nov 2026", detail: "due 28 Dec 2026 · not assigned" });
  });
  it("the team's workload is for the Head and the Admin", async () => {
    expect(last(await chat(["show workload"])).reply.list?.map((l) => l.label)).toContain("Priya Nair");
    const t = last(await chat(["show workload"], "staff"));
    expect(t.outcome).toBe("refused");
    expect(t.reply.list?.map((l) => l.label)).toEqual(["Sadaf Malik"]);
  });
});

describe("answers with their source, or “I don't know”", () => {
  it("how to, from the guide", async () => {
    const t = last(await chat(["how do I add a client?"]));
    expect(t.reply.text).toContain("Press “Add client”");
    expect(t.reply.sources).toEqual([{ label: "Guide: Clients › How to add a client", href: null }]);
    expect(t.reply.links?.[0]?.href).toBe("/clients");
  });
  it("a tax number comes word for word from the rule, with its status; Staff get no link into Settings", async () => {
    const t = last(await chat(["what is the mandatory VAT registration threshold?"]));
    expect(t.reply.text).toContain("AED 375,000");
    expect(t.reply.text).toContain("Not yet confirmed by the tax team.");
    expect(t.reply.sources?.[0]).toMatchObject({ label: "Tax rule: VAT mandatory registration threshold", href: expect.stringContaining("/settings/rules") });
    expect(last(await chat(["what is the mandatory VAT registration threshold?"], "staff")).reply.sources?.[0]?.href).toBeNull();
  });
  it("shows both rules when both fit", async () => {
    const t = last(await chat(["what is the corporate tax rate?"]));
    expect(t.reply.sources).toHaveLength(2);
    expect(t.reply.text).toContain("9%");
    expect(t.reply.text).toContain("0%");
  });
  it.each(["what is the penalty for smoking in the office?", "how do I claim my travel expenses?", "what is the capital gains rate in France?", "what is the DMTT registration deadline in Qatar?"])("says it doesn't know: %s", async (q) => {
    expect(last(await chat([q]))).toMatchObject({ outcome: "no_answer", reply: { text: UNKNOWN_ANSWER } });
  });
  it("a rule that has ended is not given as today's", () => {
    expect(ruleDocs(RULES, TODAY).map((d) => d.ref)).not.toContain("pen.old");
    expect(ruleDocs(RULES, isoDate("2026-04-13")).map((d) => d.ref)).toContain("pen.old");
  });
  it("filing, sending to a client, deleting, rules and fees: explains, never does", async () => {
    const t = last(await chat(["file the VAT return"]));
    expect(t).toMatchObject({ outcome: "refused", action: null });
    expect(t.reply.text).toContain("I can’t do this for you");
    expect(t.reply.text).toContain("Press “Mark filed”");
    for (const s of ["delete the client Coral", "change the VAT rate to 6%", "send the draft to the client", "raise the invoice", "approve the proposal"]) {
      expect(last(await chat([s])), s).toMatchObject({ outcome: "refused", action: null });
    }
  });
  it("not understood: offers the three starters, and a client it may have meant", async () => {
    const t = last(await chat(["blue bananas"]));
    expect(t.outcome).toBe("not_understood");
    expect(t.reply.text).toBe("I didn’t understand. Did you mean:");
    expect(t.reply.options?.map((o) => o.label)).toEqual(["Assign work", "Find a task", "Help with this page"]);
    expect(last(await chat(["Coral"])).reply.options?.[0]).toEqual({ label: "Show Coral Bay Foods LLC", send: "Show client Coral Bay Foods LLC" });
  });
  it("help with this page follows the page", async () => {
    const t = last(await chat(["Help with this page"], "staff", `/clients/${CORAL}?tab=documents`));
    expect(t.reply.text).toContain("Every client and their work");
    expect(guideFor("/somewhere", GUIDES)).toBeNull();
  });
  it("a local model's closeness can find other words for the same thing", () => {
    const docs = GUIDES.flatMap((g) => g.docs);
    expect(search("onboard a new customer", docs)).toEqual([]);
    const hit = search("onboard a new customer", docs, new Map([["guide:clients#how-to-add-a-client", 0.8]]));
    expect(pickAnswer(hit)[0]?.heading).toBe("How to add a client");
  });
  it("reads a guide file: title, pages, one part per heading", () => {
    const g = parseGuide("x.md", "# Payments\r\nPage: /payments, /payments/*\r\n\r\n## How to raise\r\nPress it.\r\n\r\n## Empty\r\n");
    expect(g).toMatchObject({ title: "Payments", pages: ["/payments", "/payments/*"], docs: [{ ref: "x#how-to-raise", body: "Press it.", link: "/payments" }] });
  });
});

describe("the local model is only a helper", () => {
  const model = (over: Partial<Parameters<typeof think>[3]> = {}) => ({ toCommand: async () => null, answer: async () => null, ...over });
  it("puts a free sentence into one of our commands, which still asks and still needs Confirm", async () => {
    const t = await think("could sadaf take over the registrations from now on", null, office(), model({ toCommand: async () => cmd("assign registrations to Sadaf") }));
    expect(t).toMatchObject({ engine: "model", outcome: "asked", draft: { asking: "tasks", personId: SADAF }, action: null });
  });
  it("is not asked when our own patterns understand", async () => {
    let asked = 0;
    const t = await think("what's overdue", null, office(), model({ toCommand: async () => { asked++; return null; } }));
    expect(asked).toBe(0);
    expect(t.engine).toBe("commands");
  });
  it("never rewords a tax rule", async () => {
    const t = await think("what is the mandatory VAT registration threshold?", null, office(), model({ answer: async () => "It is AED 1." }));
    expect(t.engine).toBe("commands");
    expect(t.reply.text).toContain("AED 375,000");
  });
  it("can't give Staff more: an assign command it makes is refused too", async () => {
    const t = await think("let priya do everything", null, office("staff"), model({ toCommand: async () => cmd("assign everything to Priya Nair") }));
    expect(t).toMatchObject({ outcome: "refused", action: null });
  });
  void HEAD;
});

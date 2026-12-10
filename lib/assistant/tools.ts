/**
 * What Claude can do in a conversation: look things up, and prepare a Confirm card. Each tool
 * reads as the logged-in person, through the same functions as the screens, and none of them
 * changes anything: a card only becomes a change when the person presses Confirm.
 *
 * What a tool returns is sent to Anthropic. So it holds what an answer needs (client, service,
 * stage, deadline, colleague, checklist) and never contact details, TRNs, ID numbers, files,
 * comments or money.
 */
import { z } from "zod";
import { applyTaskQuery, isFinished, TASK_FILTERS, type TaskQuery, type TaskRow } from "../tasks/model";
import { addDays, daysBetween, formatDate, isIsoDate, type IsoDate } from "../tax-rules/dates";
import { assignPeople, PRIORITIES, PRIORITY_LABELS } from "../team/assign";
import { thisWeek, type Person } from "../team/model";
import { countedFrom, taskTitle, type Brain, type BrainData, type ClientInfo, type Result } from "./brain";
import { search, type Doc } from "./knowledge";
import { matchNames, matchWork } from "./match";
import { ME } from "./parse";
import { newDraft, type AssistantAction, type AssistantReply, type Draft } from "./types";

/** What one answer looked at and prepared. Claude's text is checked against this before it is shown. */
export interface Desk {
  /** parts of the guide, tax rules and services it read, by their mark ("S1") */
  docs: Map<string, Doc>;
  /** every text it was given */
  seen: string[];
  card: { card: NonNullable<AssistantReply["card"]>; action: AssistantAction } | null;
  /** the app said no (for example: Staff can't assign) */
  refused: boolean;
  used: string[];
}
export const newDesk = (): Desk => ({ docs: new Map(), seen: [], card: null, refused: false, used: [] });

export interface Tool {
  name: string;
  description: string;
  schema: z.ZodObject;
  /** shown while it works */
  step: string;
  run(input: unknown): Promise<string>;
}

/** Short names for tasks and clients, so Claude doesn't have to copy long ids. */
export const ref = (id: string): string => id.slice(-8);
export const byRef = <T extends { id: string }>(items: readonly T[], r: string): T | undefined => {
  const key = r.trim().toLowerCase().replace(/^(?:task|client):/, "");
  if (key.length < 8) return undefined;
  const hits = items.filter((i) => i.id.toLowerCase() === key || ref(i.id).toLowerCase() === key);
  return hits.length === 1 ? hits[0] : undefined;
};

const day = (d: string | null | undefined) => (d && isIsoDate(d) ? formatDate(d) : null);
const STATUS: Record<string, string> = { open: "in progress", waiting_on_client: "waiting on the client", with_fta: "with the FTA", done: "done", closed: "closed" };

/** "28 Dec 2026 (18 days left)": the days are counted here, so Claude never has to. */
export function inDays(d: string | null | undefined, today: IsoDate): string | null {
  if (!d || !isIsoDate(d)) return null;
  const n = daysBetween(today, d);
  return `${formatDate(d)} (${n === 0 ? "today" : n === 1 ? "tomorrow" : n > 0 ? `${n} days left` : `${-n} ${n === -1 ? "day" : "days"} overdue`})`;
}

function taskLine(t: TaskRow, today: IsoDate): string {
  const step = t.stages.indexOf(t.stage);
  const facts = [
    `id ${ref(t.id)}`,
    taskTitle(t),
    `client id ${ref(t.client_id)}`,
    `stage ${t.stage}${step >= 0 ? ` (step ${step + 1} of ${t.stages.length})` : ""}`,
    STATUS[t.status] ?? t.status,
    t.assignee_name ? `assigned to ${t.assignee_name}` : "not assigned to anyone",
  ];
  if (isFinished(t)) facts.push(`finished ${day((t.filed_at ?? t.closed_at ?? t.last_update_at).slice(0, 10))}`);
  else facts.push(`legal deadline ${inDays(t.legal_deadline, today) ?? "none"}`);
  if (!isFinished(t) && t.due_on) facts.push(`our own finish-by date ${inDays(t.due_on, today)}`);
  if (!isFinished(t) && t.fta_query_reply_by) facts.push(`FTA question to answer by ${inDays(t.fta_query_reply_by, today)}`);
  if (t.priority && t.priority !== "normal") facts.push(`priority ${PRIORITY_LABELS[t.priority]}`);
  return `- ${facts.join(" | ")}`;
}

const clientLine = (c: ClientInfo) => `- id ${ref(c.id)} | ${c.name}${c.tradeName ? ` (trade name ${c.tradeName})` : ""} | ${c.status.replace(/_/g, " ")}`;

const FILTERS = ["open", "overdue", "due_this_week", "due_soon", "waiting_on_client", "with_fta", "client_not_responding", "no_update", "past_expected", "fta_query", "done", "filed_this_month", "all"] as const;
const SHOWN = 25;
const DATE = z.string().nullable();

export function officeTools(d: BrainData, brain: Brain, today: IsoDate, desk: Desk): Tool[] {
  const tool = <S extends z.ZodObject>(name: string, step: string, description: string, schema: S, run: (input: z.infer<S>) => Promise<string>): Tool => ({
    name,
    step,
    description,
    schema,
    async run(input) {
      const p = schema.safeParse(input);
      return p.success ? run(p.data) : `That input can't be used: ${p.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`;
    },
  });
  const staff = async () => (await d.people()).filter((p) => p.active);

  /** One person by name, or the sentence that says why not. */
  async function person(name: string): Promise<Person | string> {
    const people = await staff();
    if (/^(?:me|myself|i)$/i.test(name.trim())) return people.find((p) => p.id === d.me.id) ?? "That person isn't active.";
    const found = matchNames(name, people, (p) => [p.full_name]);
    if (found.length === 1 && found[0]) return found[0];
    return found.length ? `More than one person fits “${name}”: ${found.map((p) => p.full_name).join(", ")}. Ask which one.` : `Nobody in the team is called “${name}”. The team: ${people.map((p) => p.full_name).join(", ")}.`;
  }

  /** The card for a change, made by the same code as the old commands (same checks, same words). */
  async function prepare(draft: Draft): Promise<string> {
    if (desk.card) return "There is already a card in this answer. One card at a time: tell the person to confirm it first, then ask for the next change.";
    const r: Result = await brain.carryOn(draft);
    if (r.reply.card && r.action) {
      desk.card = { card: r.reply.card, action: r.action };
      return `The card is ready and the person will see it under your answer:\n${r.reply.card.title}\n${r.reply.card.lines.join("\n")}${r.reply.card.warnings.length ? `\nWarnings on the card: ${r.reply.card.warnings.join(" ")}` : ""}\nNothing is done until they press Confirm.`;
    }
    if (r.outcome === "refused") desk.refused = true;
    return `No card was made. The app says: ${r.reply.text}${r.reply.list?.length ? `\n${r.reply.list.map((l) => `- ${l.label}`).join("\n")}` : ""}`;
  }

  async function taskIds(refs: readonly string[]): Promise<string[] | string> {
    const open = await brain.openTasks();
    const found = refs.map((r) => byRef(open, r));
    const missing = refs.filter((_, i) => !found[i]);
    return missing.length ? `No open task has the id ${missing.join(", ")}. Use ids from find_tasks.` : found.flatMap((t) => (t ? [t.id] : []));
  }

  return [
    tool(
      "find_tasks",
      "Looking at the tasks…",
      "Finds tasks (the work the department does for clients), the most urgent first. Use it for anything about work: what is overdue, what someone has to do, where a client's return stands, when something is due.",
      z.object({
        words: z.string().nullable().describe("Words every task must fit: a client's name, a service, a tax, a period. Examples: 'Falcon VAT return', 'registration', 'CT'. null for all tasks."),
        status: z.enum(FILTERS).describe("open = not finished yet (this includes overdue ones); due_this_week = legal deadline from today to Sunday; no_update = nobody touched it for a while; all = finished ones too"),
        person: z.string().nullable().describe("Only this colleague's tasks: a name, 'me' for the person you talk with, or 'nobody' for tasks not assigned to anyone. null for everyone."),
      }),
      async ({ words, status, person: who }) => {
        const query: TaskQuery = { filter: status === "due_this_week" ? "open" : status };
        const link = new URLSearchParams({ filter: query.filter });
        if (status === "due_this_week") {
          const week = thisWeek(today);
          [query.dueFrom, query.dueTo] = [week.from, week.to];
          link.set("due_from", week.from);
          link.set("due_to", week.to);
        }
        if (who && /^(?:nobody|no one|none|unassigned)$/i.test(who.trim())) {
          query.unassigned = true;
          link.set("assignee", "none");
        } else if (who) {
          const p = await person(who);
          if (typeof p === "string") return p;
          query.assigneeId = p.id;
          link.set("assignee", p.id);
        }
        let rows = applyTaskQuery(await d.tasks(), query, await d.ctx());
        let unknown: string[] = [];
        if (words?.trim()) {
          const m = matchWork(words, rows.map((t) => ({ id: t.id, client: t.client_name, about: [t.service_name, t.service_code, t.tax, t.tracker_code.replace(/_/g, " "), t.period_label ?? ""], overdue: t.legal_deadline !== null && t.legal_deadline < today, unassigned: !t.assignee_id })));
          const ids = new Set(m.ids);
          rows = rows.filter((t) => ids.has(t.id));
          unknown = m.unknown;
        }
        const what = status === "due_this_week" ? "due from today to Sunday" : TASK_FILTERS[status].toLowerCase();
        if (rows.length === 0) return `0 tasks (${what}).${unknown.length ? ` No task has ${unknown.map((w) => `“${w}”`).join(", ")}. The name may be spelled differently: try open_client, or fewer words.` : ""}`;
        // the page can't show "words", so the link is only given when the list there is the same
        const page = words?.trim() ? "" : `\nThe same list in the app: /tasks?${link}`;
        return `${rows.length} ${rows.length === 1 ? "task" : "tasks"} (${what})${rows.length > SHOWN ? `, the first ${SHOWN}` : ""}:\n${rows.slice(0, SHOWN).map((t) => taskLine(t, today)).join("\n")}${page}`;
      },
    ),
    tool(
      "task_details",
      "Opening the task…",
      "One task in detail: its stages, and which documents and information on its checklist have arrived or are still missing. Use it for 'what are we waiting for', 'what is missing', 'what is next'.",
      z.object({ task_id: z.string().describe("the id from find_tasks") }),
      async ({ task_id }) => {
        const t = byRef(await d.tasks(), task_id);
        if (!t) return `No task has the id ${task_id}. Use an id from find_tasks.`;
        const list = await d.checklist(t.id);
        const names = (rows: typeof list) => rows.map((c) => `- ${c.label}${c.required ? "" : " (optional)"}`).join("\n");
        const [missing, here] = [list.filter((c) => !c.received), list.filter((c) => c.received)];
        return [
          taskLine(t, today),
          `Stages: ${t.stages.join(" → ")}. Now at: ${t.stage}.`,
          `Started ${day(t.started_at)}. Last update ${day(t.last_update_at.slice(0, 10))}.`,
          list.length === 0 ? "It has no checklist." : missing.length ? `Still missing (${missing.length}):\n${names(missing)}` : "Everything on the checklist has arrived.",
          here.length ? `Arrived (${here.length}):\n${names(here)}` : null,
        ]
          .filter(Boolean)
          .join("\n");
      },
    ),
    tool(
      "open_client",
      "Looking up the client…",
      "Finds a client by name (small spelling mistakes are fine) and shows their status, their work (open and finished) and which returns repeat by themselves.",
      z.object({ name: z.string().describe("the client's name or part of it") }),
      async ({ name }) => {
        const clients = await d.clients();
        const one = byRef(clients, name);
        const found = one ? [one] : matchNames(name, clients, (c) => [c.name, c.tradeName]);
        const client = found[0];
        if (!client) return `No client fits “${name}”.`;
        if (found.length > 1) return `${found.length} clients fit “${name}”:\n${found.slice(0, 12).map(clientLine).join("\n")}`;
        const rows = applyTaskQuery(await d.tasks(), { filter: "all", clientId: client.id }, await d.ctx());
        const open = rows.filter((t) => !isFinished(t));
        const done = rows.filter(isFinished).sort((a, b) => b.last_update_at.localeCompare(a.last_update_at));
        const services = new Map((await d.services()).map((s) => [s.id, `${s.code} ${s.shortName}`]));
        const repeats = await d.repeats(client.id);
        return [
          clientLine(client),
          open.length ? `Open tasks (${open.length}):\n${open.slice(0, SHOWN).map((t) => taskLine(t, today)).join("\n")}` : "No open tasks.",
          done.length ? `Finished tasks (${done.length}), the latest first:\n${done.slice(0, 5).map((t) => taskLine(t, today)).join("\n")}` : "No finished tasks.",
          repeats.length
            ? `Repeating work, where the app makes the next task by itself:\n${repeats.map((r) => `- ${services.get(r.serviceId) ?? "a service"}, ${r.frequency.replace(/_/g, " ")}: next task on ${inDays(r.nextRun, today)?.replace("overdue", "ago, so the daily job should make it soon") ?? "an unknown date"}`).join("\n")}`
            : "No repeating work is set up, so the app makes no new tasks for this client by itself.",
        ].join("\n");
      },
    ),
    tool(
      "team_workload",
      "Looking at the team’s work…",
      "How much work everyone has: open, due this week and overdue tasks per person. The Head and the Admin see the whole team, Staff see only their own numbers.",
      z.object({}),
      async () => {
        const people = assignPeople(await d.tasks(), await d.people(), await d.ctx());
        const lead = d.me.role !== "staff";
        const shown = lead ? people : people.filter((p) => p.id === d.me.id);
        const lines = shown.map((p) => `- ${p.name} (${p.role === "head" ? "Head of department" : p.role === "admin" ? "Admin" : "Staff"}): ${p.open} open, ${p.dueThisWeek} due this week, ${p.overdue} overdue`);
        return `${lead ? "The team’s work now:" : "This person is Staff, so only their own numbers can be shown:"}\n${lines.join("\n")}${lead ? "\nThe page with this: /team" : "\nTheir page: /my-work"}`;
      },
    ),
    tool("my_notifications", "Reading your notifications…", "The newest unread notifications of the person you talk with.", z.object({}), async () => {
      const items = (await d.notifications()).filter((n) => n.unread).slice(0, 12);
      return items.length ? `Unread:\n${items.map((n) => `- ${n.title} (${day(n.created_at.slice(0, 10))})`).join("\n")}\nAll of them: /notifications` : "Nothing unread.";
    }),
    tool(
      "look_up",
      "Checking the guide and the tax rules…",
      "Searches the app's own guide (how to do something in the app), FinApt's UAE tax rules (rates, thresholds, penalties, time limits) and the list of services with their stages. The only source for how the app works and for anything about tax. Not for clients or tasks.",
      z.object({ question: z.string().describe("what you need to know, in a few plain words, for example 'VAT late registration penalty' or 'how to raise an invoice'") }),
      async ({ question }) => {
        const { docs, similar } = await d.knowledge(question);
        const found = search(question, docs, similar, 0.3).slice(0, 7);
        const parts = found.map(({ doc }) => {
          const known = [...desk.docs].find(([, x]) => x.source === doc.source && x.ref === doc.ref)?.[0];
          const mark = known ?? `S${desk.docs.size + 1}`;
          desk.docs.set(mark, doc);
          const page = doc.link ? d.open(doc.link) : null;
          return `[${mark}] ${doc.source === "rule" ? "TAX RULE" : doc.source === "service" ? "SERVICE" : doc.source === "checklist" ? "GO-LIVE CHECKLIST" : "GUIDE"}: ${doc.source === "guide" ? `${doc.title} – ` : ""}${doc.heading}${doc.source === "guide" && page ? ` (page ${page})` : ""}\n${doc.body}`;
        });
        if (parts.length >= 2) return parts.join("\n\n");
        // little or nothing found: the headings, so it can ask again with the guide's own words
        const headings = docs.filter((x) => x.source !== "service").map((x) => `${x.source === "rule" ? "Tax rule" : x.title}: ${x.heading}`);
        return `${parts.length ? `${parts[0]}\n\n` : `Nothing fits “${question}”. `}If that isn't the answer, look up one of these by its own words:\n${headings.join("\n")}`;
      },
    ),
    tool(
      "work_out_deadline",
      "Working out the deadline…",
      "The legal deadline of a service for a date, worked out by the app from the tax rules. For 'when would the CT return be due if the year ends on 31 Dec 2026'. For a task that exists, use find_tasks.",
      z.object({ service: z.string().describe("for example 'CT return' or 'VAT registration'"), date: DATE.describe("YYYY-MM-DD: the last day of the period, or the day of the event. null to ask which date is needed") }),
      async ({ service, date }) => {
        const found = await brain.findServices(service);
        const s = found[0];
        if (!s) return `No service fits “${service}”.`;
        if (found.length > 1) return `More than one service fits “${service}”: ${found.slice(0, 8).map((x) => `${x.code} ${x.shortName}`).join(", ")}.`;
        const { byPeriod, byEvent } = countedFrom(s);
        const counted = byPeriod ? "the last day of the period" : byEvent ? `this date: ${s.eventLabel}` : null;
        if (!counted) return `${s.code} ${s.shortName} has no legal deadline that the app can work out. It is typed on the task by hand.`;
        if (!date || !isIsoDate(date)) return `${s.code} ${s.shortName}: the deadline is counted from ${counted}. Ask for that date.`;
        return `${s.code} ${s.shortName}, counted from ${counted} (${formatDate(date)}): the legal deadline is ${await d.deadline(s.id, { periodEnd: byPeriod ? date : null, eventDate: byEvent ? date : null })}`;
      },
    ),
    tool(
      "prepare_assignment",
      "Preparing the card…",
      "Puts a Confirm card in the chat to assign open tasks to a colleague. Nothing changes until the person presses Confirm. Only the Head and the Admin can assign work.",
      z.object({
        task_ids: z.array(z.string()).min(1).max(100).describe("ids from find_tasks"),
        person: z.string().describe("the colleague's name, or 'me'"),
        finish_by: DATE.describe("YYYY-MM-DD, only if the person gave a date. null = no new date"),
        priority: z.enum(PRIORITIES).nullable().describe("only if the person said so"),
        note: z.string().max(500).nullable().describe("a note for the colleague, only if the person wants one"),
      }),
      async ({ task_ids, person: who, finish_by, priority, note }) => {
        if (finish_by && (!isIsoDate(finish_by) || finish_by < today)) return `${finish_by} is in the past or not a date. Ask for another one.`;
        const ids = await taskIds(task_ids);
        if (typeof ids === "string") return ids;
        return prepare(newDraft("assign", { taskIds: ids, picked: ids, who: /^(?:me|myself|i)$/i.test(who.trim()) ? ME : who, due: finish_by, dueKnown: true, priority, note: note?.trim() || null }));
      },
    ),
    tool(
      "prepare_reminder",
      "Preparing the card…",
      "Puts a Confirm card in the chat to remind a COLLEAGUE about open tasks, inside the app. Never for clients. Nothing is sent until the person presses Confirm.",
      z.object({ task_ids: z.array(z.string()).min(1).max(10).describe("ids from find_tasks"), person: z.string().describe("the colleague's name"), note: z.string().max(500).nullable().describe("a short message, only if the person wants one") }),
      async ({ task_ids, person: who, note }) => {
        const ids = await taskIds(task_ids);
        if (typeof ids === "string") return ids;
        return prepare(newDraft("remind", { taskIds: ids, picked: ids, who, note: note?.trim() || null }));
      },
    ),
    tool(
      "prepare_new_task",
      "Preparing the card…",
      "Puts a Confirm card in the chat to create a new task for a client. Nothing is created until the person presses Confirm.",
      z.object({
        client: z.string().describe("the client's name"),
        service: z.string().describe("for example 'VAT return' or 'CT registration'"),
        date: DATE.describe("YYYY-MM-DD: the date the legal deadline is counted from (the last day of the period, or the day of the event). null if you don't have it: the app then says which date to ask for"),
        date_unknown: z.boolean().describe("true only if the person said they don't have that date"),
        person: z.string().nullable().describe("who does it: a name or 'me'. null if not said"),
      }),
      async ({ client, service, date, date_unknown, person: who }) => {
        if (date && !isIsoDate(date)) return `${date} is not a date.`;
        const c = byRef(await d.clients(), client);
        return prepare(newDraft("create_task", { client: c?.name ?? client, clientId: c?.id ?? null, service, date, dueKnown: date !== null || date_unknown, who: who && /^(?:me|myself|i)$/i.test(who.trim()) ? ME : who }));
      },
    ),
  ];
}

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
/** Today and the next two weeks by name, so "by Friday" is never worked out wrongly. */
export function daysAhead(today: IsoDate, weekday: (d: IsoDate) => number): string {
  const name = (d: IsoDate) => `${WEEKDAYS[weekday(d) - 1]} ${formatDate(d)}`;
  return `Today is ${name(today)} (Dubai). The next days: ${Array.from({ length: 14 }, (_, i) => name(addDays(today, i + 1))).join(", ")}.`;
}

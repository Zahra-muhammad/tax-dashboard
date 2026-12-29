/**
 * The assistant's brain (Layer 1): takes what someone typed, finds the people, tasks and clients
 * they mean, asks when anything is missing or could mean two things, and ends in an answer or a
 * Confirm card. It only READS. Nothing is changed here: the change on a card runs later, when the
 * person presses Confirm, through the same server actions as the screens.
 */
import type { Role } from "../auth/permissions";
import type { NotificationItem } from "../notifications/types";
import type { PageEntry } from "../search/query";
import { formatDate, isIsoDate, type IsoDate } from "../tax-rules/dates";
import { applyTaskQuery, type FilterContext, type TaskRow } from "../tasks/model";
import { assignPeople, assignWarnings, isAssignable, PRIORITY_LABELS, toAssignTask, type AssignPerson } from "../team/assign";
import { thisWeek, type Person } from "../team/model";
import { explain, guideFor, pickAnswer, search, sourceLabel, type Doc, type GuidePage, type ServiceInfo } from "./knowledge";
import { matchNames, matchWork, words, type WorkItem } from "./match";
import { ME, parseAnswer, parseCommand, readDate, type Answer, type Command } from "./parse";
import { newDraft, UNKNOWN_ANSWER, type AssistantAction, type AssistantReply, type Draft, type Outcome } from "./types";

export interface ClientInfo {
  id: string;
  name: string;
  tradeName: string | null;
  status: string;
}

/** Everything it can look at. The app reads it as the logged-in person (their row rules apply). */
export interface BrainData {
  me: { id: string; name: string; role: Role };
  path: string;
  ctx(): Promise<FilterContext>;
  people(): Promise<Person[]>;
  tasks(): Promise<TaskRow[]>;
  clients(): Promise<ClientInfo[]>;
  services(): Promise<ServiceInfo[]>;
  notifications(): Promise<NotificationItem[]>;
  guides(): Promise<GuidePage[]>;
  /** everything it may answer from, with a local model's closeness scores when there is one */
  knowledge(question: string): Promise<{ docs: Doc[]; similar: ReadonlyMap<string, number> | null }>;
  /** the checklist of one task */
  checklist(taskId: string): Promise<{ label: string; required: boolean; received: boolean }[]>;
  /** a client's repeating returns: the app makes the next task by itself on `nextRun` */
  repeats(clientId: string): Promise<{ serviceId: string; frequency: string; nextRun: string }[]>;
  /** the legal deadline from the app's own rules, in words ("28 Oct 2026", or why there is none) */
  deadline(serviceId: string, dates: { periodEnd: string | null; eventDate: string | null }): Promise<string>;
  pages: PageEntry[];
  /** the page a link opens, or null when this person may not open it */
  open(link: string | null): string | null;
}

/**
 * A small AI model on our own computer (model.ts), for sentences these commands can't read. Left
 * out when none is set up or it can't be reached. Claude doesn't come through here: with a key it
 * runs the whole conversation itself (chat.ts), and this brain prepares its cards.
 */
export interface AiModel {
  /** one of our commands, or null when it isn't sure */
  toCommand(text: string, today: IsoDate): Promise<Command | null>;
  /** an answer made only from these parts of the guide, or null */
  answer(question: string, docs: readonly Doc[]): Promise<string | null>;
}

export interface Result {
  reply: AssistantReply;
  outcome: Outcome;
  draft: Draft | null;
  action: AssistantAction | null;
}

export interface Thought extends Result {
  /** what it took the question to mean, for the log */
  understood: Record<string, unknown> | null;
  engine: "commands" | "model";
}

const SHOWN = 20;
const MOST = 100;
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const asks = (labels: readonly string[]) => labels.map((label) => ({ label, send: label }));

function say(text: string, outcome: Outcome, more: Partial<AssistantReply> = {}, state: { draft?: Draft; action?: AssistantAction } = {}): Result {
  return { reply: { text, ...more }, outcome, draft: state.draft ?? null, action: state.action ?? null };
}

const STARTERS = [
  { label: "Assign work", send: "Assign work" },
  { label: "Find a task", send: "Find task" },
  { label: "Help with this page", send: "Help with this page" },
];

const day = (d: string | null | undefined) => (d && isIsoDate(d) ? formatDate(d) : null);
export const taskTitle = (t: TaskRow) => [`${t.service_name} – ${t.client_name}`, t.period_label].filter(Boolean).join(" · ");
const taskDetail = (t: TaskRow) => [t.legal_deadline ? `due ${day(t.legal_deadline)}` : "no legal deadline", t.assignee_name ?? "not assigned"].join(" · ");
const taskList = (rows: readonly TaskRow[]) => rows.map((t) => ({ label: taskTitle(t), detail: taskDetail(t), href: `/tasks/${t.id}` }));
const numbered = (choices: Draft["choices"]): Partial<AssistantReply> => ({
  numbered: true,
  list: choices.map((c) => ({ label: c.label, detail: null, href: null })),
  options: choices.length <= 6 ? choices.map((c, i) => ({ label: c.label, send: String(i + 1) })) : undefined,
});
const withText = (r: Result, before: string): Result => (before ? { ...r, reply: { ...r.reply, text: before + r.reply.text } } : r);
/** Is a service's legal deadline counted from the end of a period, or from something that happened? */
export function countedFrom(s: ServiceInfo): { byPeriod: boolean; byEvent: boolean } {
  const byPeriod = s.ruleType === "months_after_year_end" || s.ruleType === "days_after_period_end";
  return { byPeriod, byEvent: !byPeriod && s.eventLabel !== null && s.ruleType !== null && s.ruleType !== "manual" };
}
const badDate = (d: string | null) => (d ? `“${d}” is in the past, or not a date I can read. ` : "");

export class Brain {
  constructor(
    private readonly d: BrainData,
    private readonly today: IsoDate,
  ) {}

  /** Only the Head and the Admin give work to other people, here as on the screens. */
  private get lead(): boolean {
    return this.d.me.role !== "staff";
  }
  private onPage(kind: "tasks" | "clients"): string | null {
    return new RegExp(`^/${kind}/(${UUID})`, "i").exec(this.d.path)?.[1] ?? null;
  }
  private async staff(): Promise<Person[]> {
    return (await this.d.people()).filter((p) => p.active);
  }

  // ------------------------------------------------------------- finding the work

  async openTasks(): Promise<TaskRow[]> {
    return applyTaskQuery(await this.d.tasks(), { filter: "open" }, await this.d.ctx()).filter(isAssignable);
  }

  /** The open tasks someone described; "this task" and "this client" mean the page they are on. */
  private async findWork(what: string): Promise<{ rows: TaskRow[]; unknown: string[] }> {
    const open = await this.openTasks();
    const onTask = this.onPage("tasks");
    if (onTask && /^(?:this|it|this one|this task|the task|this work)$/i.test(what.trim())) return { rows: open.filter((t) => t.id === onTask), unknown: [] };
    const here = /\b(?:(?:of|for|from) )?this (?:client|company)(?:['’]s)?\b/i;
    const clientId = here.test(what) ? this.onPage("clients") : null;
    const pool = clientId ? open.filter((t) => t.client_id === clientId) : open;
    const left = clientId ? what.replace(here, " ").trim() : what;
    const items = pool.map(
      (t): WorkItem => ({
        id: t.id,
        client: t.client_name,
        about: [t.service_name, t.service_code, t.tax, t.tracker_code.replace(/_/g, " "), t.period_label ?? ""],
        overdue: t.legal_deadline !== null && t.legal_deadline < this.today,
        unassigned: !t.assignee_id,
      }),
    );
    const m = matchWork(clientId && /^(?:work|tasks?)?$/i.test(left) ? "all work" : left, items);
    const ids = new Set(m.ids);
    return { rows: pool.filter((t) => ids.has(t.id)), unknown: m.unknown };
  }

  private nothingFound(what: string, unknown: string[]): string {
    return `I found no open task for “${what}”.${unknown.length ? ` Nothing matches ${unknown.map((w) => `“${w}”`).join(", ")}.` : ""}`;
  }

  // ------------------------------------------------------------- finding the person

  /** Fills in the person, or gives back the question to ask. */
  private async person(draft: Draft, ask: string): Promise<Result | null> {
    if (draft.personId) return null;
    const people = await this.staff();
    const options = asks(people.filter((p) => p.role === "staff").slice(0, 8).map((p) => p.full_name));
    if (!draft.who) return say(ask, "asked", { options }, { draft: { ...draft, asking: "who" } });
    if (draft.who === ME) {
      draft.personId = this.d.me.id;
      draft.personName = this.d.me.name;
      return null;
    }
    const found = matchNames(draft.who, people, (p) => [p.full_name]);
    const only = found.length === 1 ? found[0] : undefined;
    if (only) {
      draft.personId = only.id;
      draft.personName = only.full_name;
      return null;
    }
    if (found.length === 0) {
      const client = draft.intent === "remind" ? matchNames(draft.who, await this.d.clients(), (c) => [c.name, c.tradeName])[0] : undefined;
      if (client) {
        return say(`“${client.name}” is a client. I never send anything to clients. You can do it yourself: open the client’s task and press “Request missing documents”.`, "refused", {
          links: [{ label: `Open ${client.name}`, href: `/clients/${client.id}` }],
        });
      }
      return say(`I can’t find “${draft.who}” in the team. ${ask}`, "asked", { options }, { draft: { ...draft, who: null, asking: "who" } });
    }
    const choices = found.slice(0, SHOWN).map((p) => ({ id: p.id, label: p.full_name }));
    return say(`More than one person matches “${draft.who}”. Who do you mean?`, "asked", numbered(choices), { draft: { ...draft, choices, asking: "person" } });
  }

  // -------------------------------------------------------------------------- assign

  private async assign(draft: Draft): Promise<Result> {
    if (!this.lead) {
      const heads = (await this.staff()).filter((p) => p.role === "head").map((p) => p.full_name);
      return say(
        `Only the Head of department or an Admin can assign work to people.${heads.length ? ` Please ask ${heads.join(" or ")}.` : ""} You can create a task for yourself, or remind a colleague about a task.`,
        "refused",
      );
    }
    const open = await this.openTasks();
    const here = this.onPage("tasks");
    if (draft.taskIds.length === 0 && !draft.what && here && open.some((t) => t.id === here)) draft.what = "this task";
    if (draft.taskIds.length === 0) {
      const again = { ...draft, what: null, asking: "what" as const };
      if (!draft.what) {
        const to = draft.who && draft.who !== ME ? ` should go to ${draft.personName ?? draft.who}` : " should I assign";
        return say(`Which work${to}? Say the type, the client, or both. For example: “registration work”, or “VAT returns for” and the client’s name.`, "asked", { options: asks(["Overdue work", "Unassigned work", "Registration work", "VAT returns"]) }, { draft: again });
      }
      const { rows, unknown } = await this.findWork(draft.what);
      if (rows.length === 0) return say(`${this.nothingFound(draft.what, unknown)} Which work should I assign?`, "asked", { links: [{ label: "See all open tasks", href: "/tasks" }] }, { draft: again });
      if (rows.length > MOST) return say(`“${draft.what}” is ${rows.length} open tasks, which is too many at once. Please add a type, a client or a tax (for example “overdue VAT returns”).`, "asked", {}, { draft: again });
      draft.taskIds = rows.map((t) => t.id);
      if (/\b(?:all|every|everything)\b/i.test(draft.what)) draft.picked = [...draft.taskIds];
    }
    const missing = await this.person(draft, "Who should take the work?");
    if (missing) return missing;

    // work that person already has isn't offered again
    const byId = new Map(open.map((t) => [t.id, t]));
    const listed = draft.taskIds.flatMap((id) => byId.get(id) ?? []);
    const theirs = listed.filter((t) => t.assignee_id === draft.personId);
    const list = listed.filter((t) => t.assignee_id !== draft.personId);
    if (list.length === 0) {
      return say(theirs.length ? `${draft.personName} already has ${theirs.length === 1 ? "this task" : `all ${theirs.length} of these tasks`}. Nothing to change.` : "Those tasks are no longer open. Please ask again.", "answered", { list: taskList(theirs.slice(0, SHOWN)) });
    }
    draft.taskIds = list.map((t) => t.id);
    const keep = new Set(draft.taskIds);
    draft.picked = draft.picked?.filter((id) => keep.has(id)) ?? null;
    if (!draft.picked?.length) draft.picked = list.length === 1 ? [...draft.taskIds] : null;
    if (!draft.picked) {
      const already = theirs.length ? ` (${draft.personName} already has ${theirs.length} more.)` : "";
      return say(
        `I found ${list.length} open tasks.${already} Which ones should go to ${draft.personName}? Say “all”, or pick numbers (for example “1, 3” or “2-4”).${draft.dueKnown ? "" : " Should I add a finish-by date or a note?"}`,
        "asked",
        {
          numbered: true,
          list: taskList(list.slice(0, SHOWN)),
          options: [{ label: `All ${list.length}`, send: "All" }],
          links: list.length > SHOWN ? [{ label: `Only the first ${SHOWN} are shown. See them all in the task list`, href: "/tasks" }] : undefined,
        },
        { draft: { ...draft, asking: "tasks" } },
      );
    }
    const picked = draft.picked.flatMap((id) => byId.get(id) ?? []);
    if (!draft.dueKnown) {
      return say(
        `${plural(picked.length, "task")} for ${draft.personName}. By when should ${picked.length === 1 ? "it" : "they"} be finished? Say a date (for example “15 Dec” or “Friday”). You can add a note too (“note: …”).`,
        "asked",
        { options: [{ label: "No date", send: "No date" }] },
        { draft: { ...draft, asking: "due" } },
      );
    }
    const people = assignPeople(await this.d.tasks(), await this.d.people(), await this.d.ctx());
    const person = people.find((p) => p.id === draft.personId) ?? null;
    const lines = picked.slice(0, 12).map((t) => `${taskTitle(t)} (${t.assignee_name ? `now with ${t.assignee_name}` : "not assigned"}${t.legal_deadline ? `, legal deadline ${day(t.legal_deadline)}` : ""})`);
    if (picked.length > 12) lines.push(`and ${picked.length - 12} more`);
    lines.push(draft.due ? `Finish by: ${day(draft.due)}` : "Finish by: no new date (a date already on a task stays)");
    if (draft.priority) lines.push(`Priority: ${PRIORITY_LABELS[draft.priority]}`);
    if (draft.note) lines.push(`Note: ${draft.note}`);
    return say(
      "Please check this. Nothing changes until you press Confirm.",
      "proposed",
      { card: { title: `Assign ${plural(picked.length, "task")} to ${draft.personName}`, lines, warnings: assignWarnings({ person, tasks: picked.map(toAssignTask), dueOn: draft.due, today: this.today }) } },
      {
        draft: { ...draft, asking: "confirm" },
        action: { type: "assign", taskIds: draft.picked, personId: draft.personId ?? "", personName: draft.personName ?? "", dueOn: draft.due, priority: draft.priority, note: draft.note },
      },
    );
  }

  // -------------------------------------------------------------------------- remind

  private async remind(draft: Draft): Promise<Result> {
    const missing = await this.person(draft, "Who should I remind?");
    if (missing) return missing;
    const open = await this.openTasks();
    if (draft.taskIds.length === 0) {
      const again = { ...draft, what: null, asking: "what" as const };
      if (!draft.what && this.onPage("tasks")) draft.what = "this task";
      if (!draft.what) {
        const own = open.filter((t) => t.assignee_id === draft.personId);
        if (own.length === 0) return say(`${draft.personName} has no open task. Which task is the reminder about?`, "asked", {}, { draft: again });
        draft.taskIds = own.slice(0, SHOWN).map((t) => t.id);
      } else {
        const { rows, unknown } = await this.findWork(draft.what);
        if (rows.length === 0) return say(`I can only remind people about a task. ${this.nothingFound(draft.what, unknown)} Which task is it about?`, "asked", {}, { draft: again });
        // their own tasks first; someone else's only when nothing of theirs fits
        const own = rows.filter((t) => t.assignee_id === draft.personId);
        const fit = own.length ? own : rows;
        if (fit.length > MOST) return say(`That is ${fit.length} tasks. Please say which client or service the reminder is about.`, "asked", {}, { draft: again });
        draft.taskIds = fit.map((t) => t.id);
      }
    }
    const byId = new Map(open.map((t) => [t.id, t]));
    const list = draft.taskIds.flatMap((id) => byId.get(id) ?? []);
    if (list.length === 0) return say("That task is no longer open. Please ask again.", "answered");
    const shown: Partial<AssistantReply> = { numbered: true, list: taskList(list.slice(0, SHOWN)) };
    if (!draft.picked && list.length === 1) draft.picked = list.map((t) => t.id);
    if (!draft.picked) {
      return say(`${plural(list.length, "task")} could fit. Which one is the reminder to ${draft.personName} about? Pick a number${list.length <= 10 ? ", or say “all”" : ""}.`, "asked", shown, { draft: { ...draft, asking: "tasks" } });
    }
    if (draft.picked.length > 10) return say("I can remind someone about at most 10 tasks at a time. Please pick numbers.", "asked", shown, { draft: { ...draft, picked: null, asking: "tasks" } });
    const picked = draft.picked.flatMap((id) => byId.get(id) ?? []);
    const lines = picked.map((t) => `${taskTitle(t)} (${taskDetail(t)})`);
    if (draft.note) lines.push(`Note: ${draft.note}`);
    return say(
      `Please check this. Nothing is sent until you press Confirm.${draft.note ? "" : " To add a message first, type “note: …”."}`,
      "proposed",
      {
        card: {
          title: `Send ${draft.personName} a reminder in the app`,
          lines,
          warnings: picked.some((t) => t.assignee_id !== draft.personId) ? [`${draft.personName} is not the person working on ${picked.length === 1 ? "this task" : "all of these tasks"}.`] : [],
        },
      },
      { draft: { ...draft, asking: "confirm" }, action: { type: "remind", taskIds: draft.picked, personId: draft.personId ?? "", personName: draft.personName ?? "", note: draft.note } },
    );
  }

  // --------------------------------------------------------------------- create a task

  private async createTask(draft: Draft): Promise<Result> {
    const common = { options: asks(["CT registration", "CT return", "VAT registration", "VAT return"]) };
    if (!draft.serviceId) {
      if (!draft.service) return say("Which service is the task for? For example: “VAT return” or “CT registration”.", "asked", common, { draft: { ...draft, asking: "service" } });
      const found = await this.findServices(draft.service);
      const only = found.length === 1 ? found[0] : undefined;
      if (found.length === 0) return say(`I can’t find a service called “${draft.service}”. Which service is the task for?`, "asked", common, { draft: { ...draft, service: null, asking: "service" } });
      if (!only) {
        const choices = found.slice(0, SHOWN).map((s) => ({ id: s.id, label: `${s.code} ${s.shortName}${s.enabled ? "" : " (on hold)"}` }));
        return say(`More than one service fits “${draft.service}”. Which one?`, "asked", numbered(choices), { draft: { ...draft, choices, asking: "service" } });
      }
      draft.serviceId = only.id;
    }
    const service = (await this.d.services()).find((s) => s.id === draft.serviceId);
    if (!service) return say("That service no longer exists. Please ask again.", "answered");
    if (!service.enabled) return say(`${service.code} ${service.shortName} is on hold, so no task can be created for it yet.`, "refused");

    if (!draft.clientId && !draft.client && this.onPage("clients")) draft.client = "this client";
    const client = await this.client(draft, `Which client is the ${service.shortName} task for?`);
    if ("ask" in client) return client.ask;

    const { byPeriod, byEvent } = countedFrom(service);
    if ((byPeriod || byEvent) && !draft.dueKnown) {
      const q = byEvent
        ? `What is this date: “${service.eventLabel}”? Please type it like “31 Dec 2026”.`
        : service.tax === "VAT"
          ? "What is the last day of the VAT period? Please type it like “30 Sep 2026”."
          : "What is the last day of the financial year? Please type it like “31 Dec 2026”.";
      return say(`${q} The legal deadline is worked out from it.`, "asked", { options: [{ label: "I don’t have the date", send: "No date" }] }, { draft: { ...draft, asking: "date" } });
    }
    if (!this.lead) draft.who = ME;
    const missing = await this.person(draft, "Who should do this task?");
    if (missing) {
      if (!draft.who) missing.reply.options = [{ label: "Me", send: "me" }, ...(missing.reply.options ?? [])];
      return missing;
    }
    const periodEnd = byPeriod ? draft.date : null;
    const eventDate = byEvent ? draft.date : null;
    const deadline = await this.d.deadline(service.id, { periodEnd, eventDate });
    const same = (await this.openTasks()).filter((t) => t.client_id === client.value.id && t.service_id === service.id);
    const lines = [`Client: ${client.value.name}`, `Service: ${service.code} ${service.shortName}`];
    if (periodEnd) lines.push(`Period ends: ${day(periodEnd)}`);
    if (eventDate) lines.push(`${service.eventLabel}: ${day(eventDate)}`);
    lines.push(`Legal deadline: ${deadline}`, `Assigned to: ${draft.personName}`);
    const warnings = same.length ? [`This client already has ${same.length === 1 ? "an open task" : `${same.length} open tasks`} for this service: ${same.slice(0, 3).map((t) => t.period_label ?? `started ${day(t.started_at)}`).join(", ")}.`] : [];
    return say(
      "Please check this. Nothing is created until you press Confirm.",
      "proposed",
      { card: { title: "Create a task", lines, warnings } },
      { draft: { ...draft, asking: "confirm" }, action: { type: "create_task", clientId: client.value.id, serviceId: service.id, periodEnd, eventDate, personId: draft.personId ?? "", personName: draft.personName ?? "" } },
    );
  }

  /** The services someone named in their own words, the closest first. */
  async findServices(name: string): Promise<ServiceInfo[]> {
    const typed = name
      .replace(/\bcorporat(?:e|ion) tax\b/gi, "CT")
      .replace(/\btransfer pricing\b/gi, "TP")
      .replace(/\be-?invoic(?:e|ing)\b/gi, "E-invoicing")
      .replace(/\breturns\b/gi, "return");
    return matchNames(typed, await this.d.services(), (s) => [`${s.code} ${s.shortName}`, `${s.code} ${s.tax} ${s.name}`], new Set(["service", "the", "a", "an"]));
  }

  /** Fills in the client, or gives back the question to ask. */
  private async client(draft: Draft, question: string): Promise<{ value: ClientInfo } | { ask: Result }> {
    const clients = await this.d.clients();
    if (!draft.clientId && /^(?:this|it|this client|this company|here)$/i.test(draft.client ?? "")) {
      draft.clientId = this.onPage("clients") ?? (await this.d.tasks()).find((t) => t.id === this.onPage("tasks"))?.client_id ?? null;
      if (!draft.clientId) draft.client = null;
    }
    const known = clients.find((c) => c.id === draft.clientId);
    if (known) return { value: known };
    if (!draft.client) return { ask: say(question, "asked", {}, { draft: { ...draft, asking: "client" } }) };
    const found = matchNames(draft.client, clients, (c) => [c.name, c.tradeName]);
    const only = found.length === 1 ? found[0] : undefined;
    if (only) {
      draft.clientId = only.id;
      return { value: only };
    }
    if (found.length === 0) {
      return { ask: say(`I can’t find a client called “${draft.client}”. ${question}`, "asked", { links: [{ label: "See all clients", href: "/clients" }] }, { draft: { ...draft, client: null, asking: "client" } }) };
    }
    const choices = found.slice(0, SHOWN).map((c) => ({ id: c.id, label: c.name }));
    return { ask: say(`${found.length} clients match “${draft.client}”. Which one do you mean?`, "asked", numbered(choices), { draft: { ...draft, choices, asking: "client" } }) };
  }

  // -------------------------------------------------------------------- looking things up

  private async showClient(draft: Draft): Promise<Result> {
    const c = await this.client(draft, "Which client are you looking for?");
    if ("ask" in c) return c.ask;
    const open = applyTaskQuery(await this.d.tasks(), { filter: "open", clientId: c.value.id }, await this.d.ctx());
    const late = open.filter((t) => t.legal_deadline !== null && t.legal_deadline < this.today).length;
    return say(`${c.value.name} (${c.value.status.replace(/_/g, " ")}): ${open.length ? `${plural(open.length, "open task")}${late ? `, ${late} overdue` : ""}.` : "no open tasks."}`, "answered", {
      list: taskList(open.slice(0, 8)),
      links: [{ label: `Open ${c.value.name}`, href: `/clients/${c.value.id}` }],
    });
  }

  private async findTask(draft: Draft): Promise<Result> {
    if (!draft.what) return say("Which task? Say the client, the service, or both. For example: “VAT return” and the client’s name.", "asked", {}, { draft: { ...draft, asking: "what" } });
    const { rows, unknown } = await this.findWork(draft.what);
    const all = { label: "See all tasks", href: "/tasks" };
    if (rows.length === 0) return say(this.nothingFound(draft.what, unknown), "answered", { links: [all] });
    return say(`I found ${plural(rows.length, "open task")}${rows.length > 10 ? ". The first 10:" : ":"}`, "answered", { list: taskList(rows.slice(0, 10)), links: rows.length > 10 ? [all] : undefined });
  }

  /** "show Falcon", "open payments": a page, a client, a person or a task. */
  private async findAny(what: string): Promise<Result> {
    const asked = words(what).join(" ");
    const page = this.d.pages.find((p) => [asked, asked.replace(/ page$/, "")].includes(words(p.label).join(" ")));
    if (page) return say(`Here it is:`, "answered", { links: [{ label: `Open ${page.label}`, href: page.href }] });
    if (matchNames(what, await this.d.clients(), (c) => [c.name, c.tradeName]).length) return this.showClient(newDraft("show_client", { client: what }));
    if (this.lead && matchNames(what, await this.staff(), (p) => [p.full_name]).length) return this.workload(what);
    const { rows } = await this.findWork(what);
    if (rows.length) return this.findTask(newDraft("find_task", { what }));
    return say(`I can’t find “${what}” in the clients, the open tasks or the pages. “Search anything” in the menu also looks in contacts, invoices, proposals and documents.`, "not_understood", { options: STARTERS });
  }

  private async overdue(who: string | null, week: boolean): Promise<Result> {
    const whose = await this.oneName(who);
    if ("ask" in whose) return whose.ask;
    const ctx = await this.d.ctx();
    const rows = await this.d.tasks();
    const range = thisWeek(ctx.today);
    const late = applyTaskQuery(rows, { filter: "overdue", assigneeId: whose.id }, ctx);
    const due = week ? applyTaskQuery(rows, { filter: "open", assigneeId: whose.id, dueFrom: range.from, dueTo: range.to }, ctx) : [];
    const person = whose.id ? `&assignee=${whose.id}` : "";
    const links = [{ label: "See all overdue tasks", href: `/tasks?filter=overdue${person}` }];
    if (week) links.push({ label: "See what is due this week", href: `/tasks?filter=open&due_from=${range.from}&due_to=${range.to}${person}` });
    const now = late.length ? `${plural(late.length, "task")} ${late.length === 1 ? "is" : "are"} overdue${whose.label}.` : `Nothing is overdue${whose.label}.`;
    const soon = !week ? "" : due.length ? ` ${plural(due.length, "more task")} ${due.length === 1 ? "is" : "are"} due by Sunday.` : " Nothing else is due by Sunday.";
    return say(now + soon, "answered", { list: taskList([...late.slice(0, 10), ...due.slice(0, 10)]), links });
  }

  private async dueWeek(who: string | null): Promise<Result> {
    const whose = await this.oneName(who);
    if ("ask" in whose) return whose.ask;
    const ctx = await this.d.ctx();
    const range = thisWeek(ctx.today);
    const rows = applyTaskQuery(await this.d.tasks(), { filter: "open", assigneeId: whose.id, dueFrom: range.from, dueTo: range.to }, ctx);
    return say(rows.length ? `${plural(rows.length, "task")} ${rows.length === 1 ? "has its" : "have their"} legal deadline by Sunday${whose.label}.` : `No legal deadline by Sunday${whose.label}.`, "answered", {
      list: taskList(rows.slice(0, 10)),
      links: [{ label: "Open this list", href: `/tasks?filter=open&due_from=${range.from}&due_to=${range.to}${whose.id ? `&assignee=${whose.id}` : ""}` }],
    });
  }

  /** One person for a list, or the question which of two people is meant. */
  private async oneName(who: string | null): Promise<{ id: string | null; label: string } | { ask: Result }> {
    if (!who || /^(?:everyone|everybody|all|(?:the |our )?team|us|we)$/i.test(who)) return { id: null, label: "" };
    if (who === ME) return { id: this.d.me.id, label: " for you" };
    const found = matchNames(who, await this.staff(), (p) => [p.full_name]);
    const only = found.length === 1 ? found[0] : undefined;
    if (only) return { id: only.id, label: ` for ${only.full_name}` };
    if (found.length === 0) return { ask: say(`I can’t find “${who}” in the team.`, "answered", { options: STARTERS }) };
    return { ask: say(`More than one person matches “${who}”. Who do you mean?`, "asked", { options: found.map((p) => ({ label: p.full_name, send: `Overdue work of ${p.full_name}` })) }) };
  }

  private async workload(who: string | null): Promise<Result> {
    const people = assignPeople(await this.d.tasks(), await this.d.people(), await this.d.ctx());
    const line = (p: AssignPerson) => ({ label: p.name, detail: `${p.open} open · ${p.dueThisWeek} due this week · ${p.overdue} overdue`, href: `/tasks?filter=open&assignee=${p.id}` });
    const me = people.filter((p) => p.id === this.d.me.id);
    if (who === ME || !this.lead) {
      return say(who === ME ? "Your work now:" : "The team’s workload is for the Head of department and the Admin. This is yours:", who === ME ? "answered" : "refused", { list: me.map(line), links: [{ label: "Open My Work", href: "/my-work" }] });
    }
    const team = [{ label: "Open Team", href: "/team" }];
    const found = who ? matchNames(who, people, (p) => [p.name]) : people.filter((p) => p.role === "staff" || p.open > 0).sort((a, b) => a.open - b.open);
    if (found.length === 0) return say(`I can’t find “${who}” in the team.`, "answered", { links: team });
    return say(who ? "Their work now:" : "The team’s work now, the person with the fewest open tasks first:", "answered", { list: found.map(line), links: team });
  }

  private async myTasks(): Promise<Result> {
    const rows = applyTaskQuery(await this.d.tasks(), { filter: "open", assigneeId: this.d.me.id }, await this.d.ctx());
    return say(rows.length ? `You have ${plural(rows.length, "open task")}. The most urgent first:` : "You have no open tasks.", "answered", { list: taskList(rows.slice(0, 10)), links: [{ label: "Open My Work", href: "/my-work" }] });
  }

  private async news(): Promise<Result> {
    const items = (await this.d.notifications()).filter((n) => n.unread);
    return say(items.length ? "Your newest unread notifications:" : "You have no unread notifications.", "answered", {
      list: items.slice(0, 8).map((n) => ({ label: n.title, detail: n.body, href: this.d.open(n.link) })),
      links: [{ label: "View all notifications", href: "/notifications" }],
    });
  }

  // --------------------------------------------------------------------- help and answers

  private async helpPage(): Promise<Result> {
    const g = guideFor(this.d.path, await this.d.guides());
    const about = g?.docs.find((d) => /^what (?:this page|it) is for$/i.test(d.heading)) ?? g?.docs[0];
    if (!g || !about) return say("There is no guide for this page yet. Please ask a colleague or the Admin.", "no_answer", { options: STARTERS });
    return say(`${g.title}\n${about.body}`, "answered", {
      options: asks(g.docs.filter((d) => d !== about).slice(0, 8).map((d) => d.heading)),
      sources: [{ label: sourceLabel(about), href: null }],
    });
  }

  private async howTo(question: string | null, ai: AiModel | null): Promise<{ r: Result; model: boolean }> {
    const guides = await this.d.guides();
    if (!question) {
      const steps = guideFor(this.d.path, guides)?.docs.filter((d) => /^how\b/i.test(d.heading)).slice(0, 8) ?? [];
      return { r: say("What would you like to do? Pick one, or type your question.", "asked", { options: steps.length ? asks(steps.map((d) => d.heading)) : STARTERS }), model: false };
    }
    // "when is Falcon's VAT return due" is about that client's task, not about the rules
    if (/\b(?:due|deadlines?)\b/i.test(question)) {
      const left = question.replace(/['’]s\b/gi, " ").replace(/\b(?:when|what|which|is|are|the|due|dates?|deadlines?|legal|for|of|does|do|have|has)\b/gi, " ").replace(/\s+/g, " ").trim();
      const names = new Set((await this.d.clients()).flatMap((c) => [...words(c.name), ...words(c.tradeName ?? "")]).filter((w) => w.length > 3));
      if (words(left).some((w) => names.has(w)) && (await this.findWork(left)).rows.length) return { r: await this.findTask(newDraft("find_task", { what: left })), model: false };
    }
    // a guide heading, typed or pressed word for word, is that part
    const exact = guides.flatMap((g) => g.docs).find((d) => words(d.heading).join(" ") === words(question).join(" "));
    if (exact) return { r: this.fromDocs([exact], null), model: false };
    const { docs, similar } = await this.d.knowledge(question);
    const found = pickAnswer(search(question, docs, similar));
    if (found.length === 0) return { r: say(UNKNOWN_ANSWER, "no_answer", { options: [{ label: "Help with this page", send: "Help with this page" }] }), model: false };
    // tax rules and services are always shown word for word; only the guide may be reworded
    const written = ai && found[0]?.source === "guide" ? await ai.answer(question, found) : null;
    return { r: this.fromDocs(found, written), model: written !== null };
  }

  private fromDocs(docs: readonly Doc[], written: string | null, before = "", outcome: Outcome = "answered"): Result {
    const first = docs[0];
    const href = first?.source === "guide" ? this.d.open(first.link) : null;
    const text = written ?? docs.map((d) => (d.source === "guide" || d.source === "checklist" ? `${d.heading}\n${d.body}` : d.body)).join("\n\n");
    return say(`${before}${text}`, outcome, {
      links: href && first ? [{ label: `Open ${first.title}`, href }] : undefined,
      sources: docs.map((d) => ({ label: sourceLabel(d), href: d.source === "guide" ? null : this.d.open(d.link) })),
    });
  }

  /** Filing, sending to clients, deleting, rules, fees…: never done here, only explained. */
  private async blocked(question: string): Promise<Result> {
    const own = "I can’t do this for you. I can assign work, create a task and remind a colleague. I never file, send to clients, delete, or change tax rules or fees.";
    const { docs, similar } = await this.d.knowledge(`how to ${question}`);
    const found = explain(question, docs, similar);
    return found ? this.fromDocs([found], null, `${own} Here is how to do it yourself:\n\n`, "refused") : say(own, "refused", { options: STARTERS });
  }

  // -------------------------------------------------------------------- the conversation

  /** A new request. */
  async run(c: Command, ai: AiModel | null): Promise<{ r: Result; model: boolean }> {
    if (c.intent === "how_to") return this.howTo(c.question, ai);
    return { r: withText(await this.dispatch(c), badDate(c.badDate)), model: false };
  }

  private dispatch(c: Exclude<Command, { intent: "how_to" }>): Promise<Result> | Result {
    switch (c.intent) {
      case "assign":
        return this.assign(newDraft("assign", { what: c.what, who: c.who, due: c.due, dueKnown: c.dueKnown, note: c.note, priority: c.priority }));
      case "remind":
        return this.remind(newDraft("remind", { what: c.what, who: c.who, note: c.note }));
      case "create_task":
        // the date a service is worked out from is always asked for by its name
        return this.createTask(newDraft("create_task", { service: c.service, client: c.client, who: c.who }));
      case "overdue":
        return this.overdue(c.who, c.week);
      case "due_week":
        return this.dueWeek(c.who);
      case "show_client":
        return this.showClient(newDraft("show_client", { client: c.client }));
      case "find_task":
        return this.findTask(newDraft("find_task", { what: c.what }));
      case "find_any":
        return this.findAny(c.what);
      case "workload":
        return this.workload(c.who);
      case "my_tasks":
        return this.myTasks();
      case "notifications":
        return this.news();
      case "help_page":
        return this.helpPage();
      case "blocked":
        return this.blocked(c.question);
      case "cancel":
        return say("OK. Nothing was changed.", "cancelled");
      case "hello":
        return say("Hello! What would you like to do?", "answered", { options: [...STARTERS, { label: "What’s overdue", send: "What's overdue" }] });
    }
  }

  /** The next step of a request: a question, a refusal, or the card. */
  carryOn(draft: Draft): Promise<Result> {
    switch (draft.intent) {
      case "assign":
        return this.assign(draft);
      case "remind":
        return this.remind(draft);
      case "create_task":
        return this.createTask(draft);
      case "show_client":
        return this.showClient(draft);
      case "find_task":
        return this.findTask(draft);
    }
  }

  /** An answer to the question asked last. Null = it doesn't fit, so read it as a new request. */
  async resume(prev: Draft, text: string): Promise<Result | null> {
    const draft: Draft = { ...prev, taskIds: [...prev.taskIds], picked: prev.picked ? [...prev.picked] : null, choices: [] };
    const a = parseAnswer(text, this.today);
    const bad = badDate(a.badDate);
    const again = (t: string): Result => say(bad + t, "asked", {}, { draft: prev });
    const next = async () => withText(await this.carryOn(draft), bad);
    const take = (x: Answer) => {
      if (draft.intent !== "create_task" && x.dueKnown) {
        draft.due = x.due;
        draft.dueKnown = true;
      }
      draft.note = x.note ?? draft.note;
      draft.priority = x.priority ?? draft.priority;
    };

    switch (prev.asking) {
      case "what":
        take(a);
        draft.what = a.all && !a.rest ? text.trim() : /\ball\b/i.test(text) ? `all ${a.rest}` : a.rest || text.trim();
        return next();
      case "who":
        take(a);
        draft.who = /^(?:me|myself|i)$/i.test(a.rest) ? ME : a.rest.replace(/^(?:to|for)\s+/i, "") || text.trim();
        return next();
      case "person":
      case "client":
      case "service": {
        const n = a.numbers.length === 1 ? a.numbers[0] : undefined;
        const chosen = n === undefined ? undefined : prev.choices[n - 1];
        if (prev.choices.length && n !== undefined && !chosen) return again(`Please pick a number from 1 to ${prev.choices.length}.`);
        if (prev.asking === "person") {
          if (chosen) [draft.personId, draft.personName] = [chosen.id, chosen.label];
          else draft.who = text.trim();
        } else if (prev.asking === "client") {
          if (chosen) draft.clientId = chosen.id;
          else draft.client = text.trim();
        } else if (chosen) draft.serviceId = chosen.id;
        else draft.service = text.replace(/\btasks?\b/gi, "").trim();
        return next();
      }
      case "date": {
        // a period end or the date of an event may well be in the past, so the year matters
        const none = a.no || (a.dueKnown && a.due === null);
        const d = none ? null : readDate(text, this.today);
        if (!none && !d) return again("I can’t read that date. Please type it like “31 Dec 2026”, or say “no date”.");
        if (d && !/\d{4}|\d[/.-]\d{1,2}[/.-]\d{2}\b|today|yesterday/i.test(text)) return again("Which year? Please type the full date, like “31 Dec 2026”.");
        draft.date = d;
        draft.dueKnown = true;
        return next();
      }
      case "tasks": {
        take(a);
        const top = Math.min(prev.taskIds.length, SHOWN);
        if (a.all) draft.picked = [...prev.taskIds];
        else if (a.numbers.some((n) => n < 1 || n > top)) return again(`Please pick numbers from 1 to ${top}, or say “all”.`);
        else if (a.numbers.length) draft.picked = a.numbers.flatMap((n) => prev.taskIds[n - 1] ?? []);
        else if (a.no && !a.dueKnown) return say("OK. Nothing was changed.", "cancelled");
        else if (!a.dueKnown && !a.note && !a.priority) return again("Please say “all”, or pick numbers (for example “1, 3”).");
        return next();
      }
      case "due":
        take(a);
        if (a.no) draft.dueKnown = true;
        if (!draft.dueKnown && !a.note && !a.priority && !a.badDate) return again("I can’t read that date. Please type it like “15 Dec”, or say “no date”.");
        return next();
      case "confirm": {
        const changed = a.due !== null || a.note !== null || a.priority !== null || (a.dueKnown && prev.due !== null);
        if (!changed && !a.yes && !a.badDate) return null;
        take(a);
        const r = await next();
        return a.yes && !changed ? { ...r, reply: { ...r.reply, text: "Please press the Confirm button. Typing “yes” is not enough, so nothing happens by mistake." } } : r;
      }
      case null:
        return null;
    }
  }

  /** Nothing fits: say so, with the likely things they may have meant. Never guess. */
  async lost(text: string): Promise<Result> {
    // a question in a few words ("vat registration threshold") that the guide or a rule answers fully
    if (words(text).length >= 2) {
      const { docs, similar } = await this.d.knowledge(text);
      const found = search(text, docs, similar).filter((f) => f.coverage >= 0.9);
      if (found.length) return this.fromDocs(pickAnswer(found), null);
    }
    const clients = matchNames(text, await this.d.clients(), (c) => [c.name, c.tradeName]).slice(0, 3);
    return say("I didn’t understand. Did you mean:", "not_understood", { options: [...clients.map((c) => ({ label: `Show ${c.name}`, send: `Show client ${c.name}` })), ...STARTERS] });
  }
}

/** Does a sentence answer the question asked last, rather than start something new? */
function answers(prev: Draft, cmd: Command | null, text: string): boolean {
  if (!cmd || cmd.intent === "blocked" || cmd.intent === "hello") return true;
  // "overdue work" as the answer to "Which work?"
  return prev.asking === "what" && (cmd.intent === "overdue" || cmd.intent === "due_week") && !/^(?:what|show|which|list)\b/i.test(text.trim());
}

export async function think(text: string, previous: Draft | null, data: BrainData, ai: AiModel | null = null): Promise<Thought> {
  const { today } = await data.ctx();
  const brain = new Brain(data, today);
  const cmd = parseCommand(text, today);

  if (previous?.asking && answers(previous, cmd, text)) {
    const r = await brain.resume(previous, text);
    if (r) return { ...r, understood: { intent: previous.intent, answer_to: previous.asking }, engine: "commands" };
  }
  if (cmd) {
    const { r, model } = await brain.run(cmd, ai);
    return { ...r, understood: { ...cmd }, engine: model ? "model" : "commands" };
  }
  // our own patterns don't fit: the AI model may put it into one of our commands
  const fromModel = ai ? await ai.toCommand(text, today) : null;
  if (fromModel) {
    const { r } = await brain.run(fromModel, ai);
    return { ...r, understood: { ...fromModel }, engine: "model" };
  }
  return { ...(await brain.lost(text)), understood: null, engine: "commands" };
}

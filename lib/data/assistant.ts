import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { AiModel, BrainData } from "@/lib/assistant/brain";
import { claudeConfig } from "@/lib/assistant/claude";
import { readChecklistFile, readGuideFiles } from "@/lib/assistant/files";
import { docKey, ruleDocs, serviceDocs, type Doc, type GuidePage, type RuleText, type ServiceInfo } from "@/lib/assistant/knowledge";
import { embed, localModel, modelConfig, warmUp } from "@/lib/assistant/model";
import { buildNav, type Role } from "@/lib/auth/permissions";
import type { CurrentUser } from "@/lib/auth/session";
import { logError } from "@/lib/log-error";
import { loadNotifications } from "@/lib/notifications/data";
import { openLink } from "@/lib/notifications/types";
import { searchPages } from "@/lib/search/pages";
import { deadlineForService } from "@/lib/tasks/deadline";
import { formatDate, type IsoDate } from "@/lib/tax-rules/dates";
import { rowsOf } from "./must";
import { loadSettings, loadTaxRules } from "./rules";
import { filterContext, loadTaskRows } from "./tasks";
import { loadPeople } from "./team";

/** Settings → General → Assistant. Off = no panel, and its actions refuse too. */
export async function assistantEnabled(supabase: SupabaseClient): Promise<boolean> {
  return (await loadSettings(supabase, ["assistant_enabled"])).assistant_enabled === true;
}

/** For the menu on every page: a failed read hides the button, the page still opens. */
export async function assistantShown(supabase: SupabaseClient): Promise<boolean> {
  try {
    return await assistantEnabled(supabase);
  } catch (error) {
    logError(error, { where: "assistant on/off" });
    return false;
  }
}

const serviceRow = z.object({
  id: z.uuid(),
  code: z.string(),
  name: z.string(),
  short_name: z.string(),
  tax: z.enum(["CT", "VAT", "TP", "EINV", "P2"]),
  enabled: z.boolean(),
  tracker: z.object({ code: z.string(), name: z.string(), stages: z.array(z.string()), expected_days: z.number().nullable() }),
  rules: z.array(z.object({ rule_type: z.string(), event_label: z.string().nullable(), description: z.string().nullable(), archived_at: z.string().nullable() })),
});

async function loadServices(supabase: SupabaseClient): Promise<ServiceInfo[]> {
  const res = await supabase
    .from("services")
    .select("id, code, name, short_name, tax, enabled, tracker:tracker_types(code, name, stages, expected_days), rules:deadline_rules(rule_type, event_label, description, archived_at)")
    .is("archived_at", null)
    .order("sort_order");
  return z.array(serviceRow).parse(rowsOf(res as { data: unknown[] | null; error: { message: string } | null })).map((s) => {
    const rule = s.rules.find((r) => r.archived_at === null);
    return {
      id: s.id, code: s.code, name: s.name, shortName: s.short_name, tax: s.tax, enabled: s.enabled, trackerCode: s.tracker.code, trackerName: s.tracker.name, stages: s.tracker.stages, expectedDays: s.tracker.expected_days,
      ruleType: rule?.rule_type ?? null, eventLabel: rule?.event_label ?? null, deadlineText: rule?.description ?? null,
    };
  });
}

/** The tax rules with their explanations, always read at that moment (never from the index). */
async function loadRuleTexts(supabase: SupabaseClient): Promise<RuleText[]> {
  const [rules, texts] = await Promise.all([loadTaxRules(supabase), supabase.from("tax_rules").select("id, explanation").is("archived_at", null)]);
  const why = new Map(rowsOf(texts).map((t) => [String(t.id), t.explanation === null ? null : String(t.explanation)]));
  return rules.map((r) => ({ ...r, explanation: why.get(r.id ?? "") ?? null }));
}

const chunkRow = z.object({ source: z.enum(["guide", "checklist"]), ref: z.string(), title: z.string(), heading: z.string(), body: z.string(), link: z.string().nullable(), pages: z.array(z.string()), sort_order: z.number() });

/** The guide as indexed (npm run assistant:index); straight from the files while nothing is indexed yet. */
async function loadGuide(supabase: SupabaseClient, role: Role): Promise<{ guides: GuidePage[]; checklist: Doc[] }> {
  const res = await supabase.from("assistant_chunks").select("source, ref, title, heading, body, link, pages, sort_order").in("source", ["guide", "checklist"]).is("archived_at", null).order("ref").limit(2000);
  const chunks = z.array(chunkRow).parse(rowsOf(res));
  if (!chunks.some((c) => c.source === "guide")) {
    // the checklist is for the Head and the Admin, as in the database
    return { guides: await readGuideFiles(), checklist: role === "staff" ? [] : await readChecklistFile() };
  }
  const guides = new Map<string, GuidePage>();
  const checklist: Doc[] = [];
  for (const c of chunks) {
    const doc: Doc = { source: c.source, ref: c.ref, title: c.title, heading: c.heading, body: c.body, link: c.link, order: c.sort_order };
    if (c.source === "checklist") checklist.push(doc);
    else {
      const page = guides.get(c.title) ?? { title: c.title, pages: c.pages, docs: [] };
      page.docs.push(doc);
      guides.set(c.title, page);
    }
  }
  for (const g of guides.values()) g.docs.sort((a, b) => a.order - b.order);
  return { guides: [...guides.values()], checklist };
}

const matchRow = z.object({ source: z.string(), ref: z.string(), similarity: z.number() });

/** How close in meaning each part is to the question, from our own model. Null when there is none. */
async function closeness(supabase: SupabaseClient, question: string): Promise<Map<string, number> | null> {
  const config = modelConfig();
  if (!config) return null;
  const vectors = await embed(config, [question], "search_query");
  if (!vectors?.[0]) return null;
  const { data, error } = await supabase.rpc("match_assistant_chunks", { p_embedding: JSON.stringify(vectors[0]), p_model: config.embed, p_limit: 12 });
  if (error) {
    logError(error, { where: "assistant: closest parts" });
    return null; // the words alone still work
  }
  return new Map(z.array(matchRow).parse(data ?? []).map((m) => [docKey({ source: m.source as Doc["source"], ref: m.ref }), m.similarity]));
}

/** Reads a thing once per question, when it is first needed. */
function once<T>(load: () => Promise<T>): () => Promise<T> {
  let value: Promise<T> | null = null;
  return () => (value ??= load());
}

const checkRow = z.object({ label: z.string(), required: z.boolean(), received: z.boolean() });

const repeatRow = z.object({ service_id: z.uuid(), frequency: z.string(), next_run: z.string() });

const clientRow = z.object({ id: z.uuid(), legal_name: z.string(), trade_name: z.string().nullable(), status: z.string() });

/** Everything the assistant can look at for one question, read as the logged-in person. */
export function assistantData(supabase: SupabaseClient, user: CurrentUser, path: string): BrainData {
  const services = once(() => loadServices(supabase));
  const guide = once(() => loadGuide(supabase, user.role));
  const rules = once(() => loadRuleTexts(supabase));
  const ctx = once(() => filterContext(supabase));
  return {
    me: { id: user.id, name: user.full_name, role: user.role },
    path,
    ctx,
    people: once(() => loadPeople(supabase)),
    tasks: once(() => loadTaskRows(supabase)),
    clients: once(async () => {
      const res = await supabase.from("clients").select("id, legal_name, trade_name, status").is("archived_at", null).order("legal_name").limit(5000);
      return z.array(clientRow).parse(rowsOf(res)).map((c) => ({ id: c.id, name: c.legal_name, tradeName: c.trade_name, status: c.status }));
    }),
    services,
    notifications: () => loadNotifications(supabase, "unread", 20),
    guides: async () => (await guide()).guides,
    async knowledge(question) {
      const [g, r, s, c, similar] = await Promise.all([guide(), rules(), services(), ctx(), closeness(supabase, question)]);
      return { docs: [...g.guides.flatMap((x) => x.docs), ...g.checklist, ...ruleDocs(r, c.today), ...serviceDocs(s)], similar };
    },
    async checklist(taskId) {
      return z.array(checkRow).parse(rowsOf(await supabase.from("task_checklist").select("label, required, received").eq("task_id", taskId).is("archived_at", null).order("sort_order")));
    },
    async repeats(clientId) {
      const res = await supabase.from("recurrences").select("service_id, frequency, next_run").eq("client_id", clientId).eq("active", true).is("archived_at", null);
      return z.array(repeatRow).parse(rowsOf(res)).map((r) => ({ serviceId: r.service_id, frequency: r.frequency, nextRun: r.next_run }));
    },
    async deadline(serviceId, dates) {
      const d = await deadlineForService(supabase, serviceId, dates);
      if (d?.result.kind === "date") return formatDate(d.result.date as IsoDate);
      return "none worked out. You can type one on the task.";
    },
    pages: searchPages(buildNav(user.role, { myOpenTasks: 0 }), user.role),
    open: (link) => openLink(link, user.role),
  };
}

/** Someone opened the assistant: load our own model in the background, so the first answer is quick. */
export async function warmUpAssistant(): Promise<void> {
  const config = usesOutsideAi() ? null : modelConfig();
  if (config) await warmUp(config);
}

/** Is an outside AI service (Claude) set up? The screens say so wherever people type a question. */
export function usesOutsideAi(): boolean {
  return claudeConfig() !== null;
}

/** Our own model (OLLAMA_URL) for the command assistant, or none. */
export function assistantModel(): AiModel | null {
  const config = modelConfig();
  return config ? localModel(config) : null;
}

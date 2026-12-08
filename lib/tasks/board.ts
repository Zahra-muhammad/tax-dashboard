import type { BoardGroup } from "@/components/tasks/TaskBoard";
import type { IsoDate } from "@/lib/tax-rules/dates";
import { timelineOf, type TaskRow } from "./model";

const TRACKER_TITLES: Record<string, string> = {
  registration: "Registration",
  deregistration: "Deregistration",
  return: "Returns",
  compliance: "Compliance (EmaraTax, reconsiderations, waivers, refunds)",
  tp_benchmarking: "TP benchmarking",
  einvoicing: "E-invoicing",
  advisory: "Advisory",
};

/** Board groups: one per tracker (or per service), columns = the tracker's stages. */
export function boardGroups(tasks: TaskRow[], today: IsoDate, by: "tracker" | "service" = "tracker"): BoardGroup[] {
  const groups = new Map<string, BoardGroup>();
  for (const t of tasks) {
    const key = by === "tracker" ? t.tracker_code : t.service_id;
    const title = by === "tracker" ? (TRACKER_TITLES[t.tracker_code] ?? t.tracker_code) : `${t.service_code} ${t.service_name}`;
    const g = groups.get(key) ?? { key, title, stages: t.stages, cards: [] };
    const tl = timelineOf(t, today);
    g.cards.push({
      id: t.id,
      clientName: t.client_name,
      serviceName: t.service_name,
      tax: t.tax,
      periodLabel: t.period_label,
      stage: t.stage,
      dayLabel: tl.dayLabel,
      dayTone: tl.dayTone,
      deadlineLabel: tl.deadlineLabel,
      deadlineTone: tl.deadlineTone,
    });
    groups.set(key, g);
  }
  return [...groups.values()];
}

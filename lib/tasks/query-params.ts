import { z } from "zod";
import { isIsoDate } from "@/lib/tax-rules/dates";
import { isTaskFilter, type TaskQuery, type TaxCode } from "./model";

/** Reads task-list filters from the URL (?filter=overdue&tax=VAT...), ignoring anything invalid. */
export function taskQueryFrom(sp: Record<string, string | string[] | undefined>, defaults: Partial<TaskQuery> = {}): { query: TaskQuery; params: Record<string, string> } {
  const params: Record<string, string> = {};
  for (const [k, v] of Object.entries(sp)) if (typeof v === "string" && v !== "") params[k] = v;
  const uuid = (v: string | undefined) => (v && z.uuid().safeParse(v).success ? v : null);
  const date = (v: string | undefined) => (v && isIsoDate(v) ? v : null);
  const tax = ["CT", "VAT", "TP", "EINV", "P2"].includes(params.tax ?? "") ? (params.tax as TaxCode) : null;
  return {
    params,
    query: {
      filter: isTaskFilter(params.filter) ? params.filter : (defaults.filter ?? "open"),
      tax: tax ?? defaults.tax ?? null,
      serviceId: uuid(params.service),
      // "service=type:registration": one type of work across the taxes
      trackerCode: /^type:[a-z_]{2,40}$/.test(params.service ?? "") ? (params.service ?? "").slice(5) : null,
      clientId: uuid(params.client) ?? defaults.clientId ?? null,
      assigneeId: uuid(params.assignee) ?? defaults.assigneeId ?? null,
      // "assignee=none": the tasks nobody is assigned to
      unassigned: params.assignee === "none",
      q: params.q ?? null,
      dueFrom: date(params.due_from),
      dueTo: date(params.due_to),
    },
  };
}

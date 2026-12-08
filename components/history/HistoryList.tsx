import { EmptyState, Pill, type PillTone } from "@/components/ui/basics";
import { fmtDateTime } from "@/lib/format";

export interface AuditRow {
  id: string;
  at: string;
  action: string;
  entity: string;
  user_name: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
}

const ACTION: Record<string, { label: string; tone: PillTone }> = {
  create: { label: "Created", tone: "green" },
  update: { label: "Changed", tone: "grey" },
  archive: { label: "Archived", tone: "red" },
  restore: { label: "Restored", tone: "grey" },
  stage_change: { label: "Stage moved", tone: "grey" },
  reassign: { label: "Reassigned", tone: "amber" },
  approve: { label: "Approved", tone: "green" },
  view_pii: { label: "Viewed ID numbers", tone: "amber" },
  delete: { label: "Removed", tone: "red" },
};

// Columns that are noise in a history list
const HIDDEN = new Set(["id", "created_at", "archived_at", "created_by"]);

function show(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "string") return value.length > 80 ? `${value.slice(0, 77)}…` : value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value).slice(0, 80);
}

const when = (at: string): string => fmtDateTime(at);

/** "Who changed what, when", shown as the History tab on clients and tasks. */
export function HistoryList({ rows, showEntity = false }: { rows: AuditRow[]; showEntity?: boolean }) {
  if (rows.length === 0) return <EmptyState title="No history yet">Changes will appear here.</EmptyState>;
  return (
    <ol className="divide-y divide-divider">
      {rows.map((r) => {
        const action = ACTION[r.action] ?? { label: r.action, tone: "grey" as const };
        const keys = Object.keys({ ...(r.before ?? {}), ...(r.after ?? {}) }).filter((k) => !HIDDEN.has(k));
        return (
          <li key={r.id} className="px-5 py-3">
            <div className="flex flex-wrap items-center gap-2 text-[13px]">
              <Pill tone={action.tone}>{action.label}</Pill>
              {showEntity ? <span className="text-muted">{r.entity.replace(/_/g, " ")}</span> : null}
              <span className="font-medium">{r.user_name ?? "System"}</span>
              <span className="text-muted">· {when(r.at)} (Dubai)</span>
            </div>
            {r.action === "update" || r.action === "stage_change" || r.action === "reassign" || r.action === "approve" ? (
              <ul className="mt-1.5 space-y-0.5 text-[12px] text-muted">
                {keys.slice(0, 8).map((k) => (
                  <li key={k}>
                    <span className="text-ink">{k.replace(/_/g, " ")}</span>: {show(r.before?.[k])} → {show(r.after?.[k])}
                  </li>
                ))}
              </ul>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

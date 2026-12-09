import Link from "next/link";
import { ButtonLink, Card, EmptyState, Pill, TaxDot, type PillTone } from "@/components/ui/basics";
import { Icon } from "@/components/ui/icons";
import { CALC_STATUS_LABEL, type CalcGroup, type CalcStatus, type CalcVersion } from "@/lib/clients/calculations";
import { fmtDateTime } from "@/lib/format";
import { formatAed } from "@/lib/money";

const TONE: Record<CalcStatus, PillTone> = { draft: "grey", in_review: "amber", approved: "green", superseded: "grey" };

export interface ReturnWithoutCalc {
  taskId: string;
  title: string;
  tax: "CT" | "VAT";
}

/**
 * The client's CT and VAT calculations, one card per return: the latest version's
 * figures, status, files and downloads, and its earlier versions folded underneath.
 */
export function ClientCalculations({
  groups,
  waiting,
  documents,
}: {
  groups: CalcGroup[];
  /** open CT / VAT returns with no calculation yet */
  waiting: ReturnWithoutCalc[];
  documents: Map<string, { name: string }>;
}) {
  if (groups.length === 0 && waiting.length === 0) {
    return (
      <Card>
        <EmptyState title="No calculations yet">
          A calculation is saved here when the CT or VAT calculator is used for this client: from a Corporate Tax or VAT return task, or from the{" "}
          <Link href="/calculator" className="underline">
            Calculator
          </Link>{" "}
          with &ldquo;Save to a client&rdquo;.
        </EmptyState>
      </Card>
    );
  }
  return (
    <div className="space-y-4" data-testid="client-calculations">
      {groups.map((g) => (
        <Card key={`${g.taskId}:${g.type}`}>
          <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-4">
            <div className="min-w-0">
              <p className="flex items-center gap-2 text-[14.5px] font-semibold">
                <TaxDot tax={g.type === "vat" ? "VAT" : "CT"} />
                {g.taskId ? (
                  <Link href={`/tasks/${g.taskId}`} className="hover:underline">
                    {g.title}
                  </Link>
                ) : (
                  g.title
                )}
                {g.filed ? <Pill tone="green">Filed</Pill> : null}
              </p>
              <p className="mt-0.5 text-[12.5px] text-muted">{versionLine(g.latest)}</p>
            </div>
            <Pill tone={TONE[g.latest.status]}>{CALC_STATUS_LABEL[g.latest.status]}</Pill>
          </div>

          <div className="px-5 pt-3 pb-4">
            {g.latest.figures.length ? (
              <dl className="flex flex-wrap gap-x-8 gap-y-2">
                {g.latest.figures.map((f) => (
                  <div key={f.label}>
                    <dt className="text-[12px] text-muted">
                      {f.label}
                      {g.latest.status !== "approved" ? " (not approved yet)" : ""}
                    </dt>
                    <dd className="text-[18px] font-semibold tabular-nums">{formatAed(f.fils)}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="text-[13px] text-muted">No figure yet: add the accounts or the VAT data in the calculator.</p>
            )}
            {g.latest.reviewComment && g.latest.status === "draft" ? (
              <p className="mt-2 rounded-[10px] bg-amber-bg px-3 py-2 text-[12.5px] text-amber-fg">Sent back by the reviewer: {g.latest.reviewComment}</p>
            ) : null}
            <FileList ids={g.latest.documentIds} documents={documents} />
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {g.taskId ? (
                <ButtonLink href={`/tasks/${g.taskId}/calculator`} variant="secondary">
                  <Icon name="calculator" size={15} />
                  Open calculator
                </ButtonLink>
              ) : null}
              <a href={`/api/calculations/${g.latest.id}/xlsx`} className="text-[12.5px] font-medium text-azure-strong underline">
                Working papers (Excel)
              </a>
              <a href={`/api/calculations/${g.latest.id}/pdf`} target="_blank" rel="noreferrer" className="text-[12.5px] font-medium text-azure-strong underline">
                Report (PDF)
              </a>
            </div>
          </div>

          {g.earlier.length ? (
            <details className="border-t border-line px-5 py-2.5">
              <summary className="cursor-pointer text-[12.5px] text-muted hover:text-ink">Earlier versions ({g.earlier.length})</summary>
              <ul className="mt-2 divide-y divide-divider">
                {g.earlier.map((v) => (
                  <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-[12.5px]">
                    <span className="text-muted">
                      <span className="font-medium text-ink-2">Version {v.version}</span> · {CALC_STATUS_LABEL[v.status]} · {fmtDateTime(v.savedAt)}
                      {v.preparedBy ? ` · ${v.preparedBy}` : ""}
                      {v.figures.map((f) => ` · ${f.label} ${formatAed(f.fils)}`).join("")}
                    </span>
                    <a href={`/api/calculations/${v.id}/xlsx`} className="font-medium text-azure-strong underline">
                      Excel
                    </a>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </Card>
      ))}

      {waiting.length ? (
        <Card>
          <p className="px-5 pt-4 text-[14px] font-semibold">Returns with no calculation yet</p>
          <ul className="divide-y divide-divider px-5 pb-2">
            {waiting.map((w) => (
              <li key={w.taskId} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-[13px]">
                <Link href={`/tasks/${w.taskId}`} className="flex items-center gap-2 hover:underline">
                  <TaxDot tax={w.tax} />
                  {w.title}
                </Link>
                <Link href={`/tasks/${w.taskId}/calculator`} className="font-medium text-azure-strong hover:underline">
                  Start the calculation
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}

function versionLine(v: CalcVersion): string {
  const parts = [`Version ${v.version}`, `saved ${fmtDateTime(v.savedAt)}`, v.preparedBy ? `by ${v.preparedBy}` : null];
  if (v.status === "approved" && v.reviewedAt) parts.push(`approved ${fmtDateTime(v.reviewedAt)}${v.reviewedBy ? ` by ${v.reviewedBy}` : ""}`);
  return parts.filter(Boolean).join(" · ");
}

function FileList({ ids, documents }: { ids: string[]; documents: Map<string, { name: string }> }) {
  const files = ids.map((id) => ({ id, doc: documents.get(id) })).filter((f): f is { id: string; doc: { name: string } } => Boolean(f.doc));
  if (!files.length) return null;
  return (
    <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-muted">
      <Icon name="file" size={14} />
      Files used:
      {files.map((f, i) => (
        <span key={f.id}>
          <a href={`/api/documents/${f.id}`} target="_blank" rel="noreferrer" className="text-ink-2 underline hover:text-ink">
            {f.doc.name}
          </a>
          {i < files.length - 1 ? "," : ""}
        </span>
      ))}
    </p>
  );
}

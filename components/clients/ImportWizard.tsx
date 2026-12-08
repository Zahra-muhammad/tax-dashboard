"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { analyzeWorkbookAction, checkDuplicatesAction, runImportAction } from "@/app/(app)/clients/import/actions";
import { Button, Card, CardHeader, Pill, type PillTone } from "@/components/ui/basics";
import { FormMessage, Input, Select } from "@/components/ui/form";
import {
  buildCandidates,
  defaultValueMaps,
  distinctEnumValues,
  ENUM_FIELDS,
  ENUM_OPTIONS,
  IMPORT_FIELDS,
  suggestField,
  type Candidate,
  type ColumnMapping,
  type EnumField,
  type ImportField,
  type ValueMaps,
} from "@/lib/import/clients";
import type { SheetData } from "@/lib/import/types";

const STATUS: Record<Candidate["status"], { label: string; tone: PillTone }> = {
  new: { label: "New", tone: "green" },
  possible_duplicate: { label: "Check: same name", tone: "amber" },
  duplicate: { label: "Duplicate", tone: "red" },
  invalid: { label: "Can't import", tone: "red" },
};

const ENUM_LABEL: Record<EnumField, string> = { legal_form: "Client type", client_type: "Licence type", tax_treatment: "Tax treatment", status: "Client status" };

export function ImportWizard() {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [sheets, setSheets] = useState<SheetData[] | null>(null);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [mapping, setMapping] = useState<ColumnMapping>([]);
  const [valueMaps, setValueMaps] = useState<ValueMaps>({});
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [done, setDone] = useState<number | null>(null);

  const sheet = sheets?.[sheetIndex];
  const enumValues = useMemo(() => (sheet ? distinctEnumValues(sheet, mapping) : {}), [sheet, mapping]);

  function pickSheet(i: number, list = sheets) {
    const s = list?.[i];
    if (!s) return;
    setSheetIndex(i);
    const m = s.headers.map(suggestField) as ColumnMapping;
    setMapping(m);
    setValueMaps(defaultValueMaps(distinctEnumValues(s, m)));
    setCandidates(null);
  }

  function setColumn(col: number, field: ImportField) {
    const next = [...mapping];
    next[col] = field;
    setMapping(next);
    setValueMaps((vm) => ({ ...defaultValueMaps(distinctEnumValues(sheet as SheetData, next)), ...vm }));
    setCandidates(null);
  }

  if (done !== null) {
    return (
      <Card className="p-6">
        <FormMessage tone="success">{done} clients imported.</FormMessage>
        <div className="mt-4"><Link href="/clients" className="underline">Go to the client list</Link></div>
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      {error ? <FormMessage tone="error">{error}</FormMessage> : null}

      <Card>
        <CardHeader title="1. Choose the file" subtitle="The team's Excel tracker (Client_Record.xlsx) or any .xlsx/.csv with one row per client or per piece of work." />
        <form
          className="flex flex-wrap items-center gap-3 p-5"
          action={(fd) =>
            start(async () => {
              setError(null);
              const r = await analyzeWorkbookAction(fd);
              if ("error" in r) setError(r.error);
              else {
                setSheets(r.sheets);
                pickSheet(0, r.sheets);
              }
            })
          }
        >
          <Input name="file" type="file" accept=".xlsx,.xls,.csv" className="max-w-sm pt-1.5" aria-label="Excel file" required />
          <Button type="submit" variant="secondary" disabled={pending}>{pending && !sheets ? "Reading…" : "Read the file"}</Button>
        </form>
      </Card>

      {sheets && sheet ? (
        <Card>
          <CardHeader title="2. Match the columns" subtitle="We guessed from the headings. Change anything that's wrong; columns set to “Don't import” are ignored." />
          <div className="space-y-4 p-5">
            <div className="max-w-xs">
              <Select aria-label="Sheet" value={sheetIndex} onChange={(e) => pickSheet(Number(e.target.value))}>
                {sheets.map((s, i) => <option key={s.name} value={i}>{s.name} ({s.rows.length} rows)</option>)}
              </Select>
            </div>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {sheet.headers.map((h, col) => (
                <label key={`${h}-${col}`} className="block rounded-[10px] border border-line p-3">
                  <span className="block truncate text-[13px] font-medium" title={h}>{h}</span>
                  <span className="block truncate text-[12px] text-muted">e.g. {String(sheet.rows.find((r) => r.cells[col] !== null)?.cells[col] ?? "empty")}</span>
                  <Select className="mt-2 h-9" value={mapping[col] ?? "skip"} onChange={(e) => setColumn(col, e.target.value as ImportField)} aria-label={`Field for ${h}`}>
                    {Object.entries(IMPORT_FIELDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                  </Select>
                </label>
              ))}
            </div>
            {!mapping.includes("legal_name") ? <FormMessage tone="error">Choose which column holds the client name.</FormMessage> : null}
          </div>
        </Card>
      ) : null}

      {sheet && ENUM_FIELDS.some((f) => (enumValues[f] ?? []).length > 0) ? (
        <Card>
          <CardHeader title="3. Match the values" subtitle="Values we don't recognise (for example “SRR”) are left empty unless you choose. We never guess silently." />
          <div className="space-y-4 p-5">
            {ENUM_FIELDS.filter((f) => (enumValues[f] ?? []).length > 0).map((field) => (
              <div key={field}>
                <p className="mb-2 text-[13px] font-medium">{ENUM_LABEL[field]}</p>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {(enumValues[field] ?? []).map((v) => (
                    <label key={v} className="flex items-center gap-2 text-[13px]">
                      <span className="w-40 truncate" title={v}>“{v}”</span>
                      <Select
                        className="h-9"
                        aria-label={`${ENUM_LABEL[field]} for ${v}`}
                        value={valueMaps[field]?.[v] ?? ""}
                        onChange={(e) => {
                          setValueMaps((vm) => ({ ...vm, [field]: { ...(vm[field] ?? {}), [v]: e.target.value || null } }));
                          setCandidates(null);
                        }}
                      >
                        <option value="">Leave empty</option>
                        {ENUM_OPTIONS[field].map((o) => <option key={o} value={o}>{o.replace(/_/g, " ")}</option>)}
                      </Select>
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      {sheet && mapping.includes("legal_name") ? (
        <Card>
          <CardHeader
            title="4. Preview and import"
            subtitle="Rows for the same client are merged. Duplicates by TRN or licence number can't be imported."
            action={
              <Button
                type="button"
                variant="secondary"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    const built = buildCandidates(sheet, mapping, valueMaps);
                    const checked = await checkDuplicatesAction(built);
                    setCandidates(checked);
                    setChosen(new Set(checked.filter((c) => c.status === "new" || c.status === "possible_duplicate").map((c) => c.key)));
                  })
                }
              >
                {pending && !candidates ? "Checking…" : "Preview"}
              </Button>
            }
          />
          {candidates ? (
            <>
              <div className="flex flex-wrap gap-2 px-5 pt-4 text-[13px]">
                {(["new", "possible_duplicate", "duplicate", "invalid"] as const).map((s) => (
                  <Pill key={s} tone={STATUS[s].tone}>{STATUS[s].label}: {candidates.filter((c) => c.status === s).length}</Pill>
                ))}
              </div>
              <div className="max-h-[480px] overflow-auto">
                <table className="w-full min-w-[720px] text-left text-[13px]">
                  <thead className="sticky top-0 border-b border-line bg-card text-[12px] text-muted">
                    <tr><th className="w-10 px-5 py-2" /><th className="px-3 py-2 font-medium">Client</th><th className="px-3 py-2 font-medium">TRN / licence</th><th className="px-3 py-2 font-medium">Rows</th><th className="px-3 py-2 font-medium">Result</th></tr>
                  </thead>
                  <tbody>
                    {candidates.map((c) => {
                      const blocked = c.status === "duplicate" || c.status === "invalid";
                      return (
                        <tr key={c.key} className="border-b border-line align-top last:border-0">
                          <td className="px-5 py-2">
                            <input
                              type="checkbox"
                              aria-label={`Import ${c.client.legal_name}`}
                              disabled={blocked}
                              checked={chosen.has(c.key)}
                              onChange={(e) => setChosen((s) => { const n = new Set(s); if (e.target.checked) n.add(c.key); else n.delete(c.key); return n; })}
                            />
                          </td>
                          <td className="px-3 py-2 font-medium">{c.client.legal_name || "(no name)"}</td>
                          <td className="px-3 py-2 tabular-nums text-muted">{[c.client.ct_trn, c.client.vat_trn, c.client.trade_license_no].filter(Boolean).join(" · ") || "—"}</td>
                          <td className="px-3 py-2 text-muted">{c.rowNumbers.join(", ")}</td>
                          <td className="px-3 py-2">
                            <Pill tone={STATUS[c.status].tone}>{STATUS[c.status].label}</Pill>
                            {c.messages.length ? <ul className="mt-1 space-y-0.5 text-[12px] text-muted">{c.messages.slice(0, 4).map((m) => <li key={m}>{m}</li>)}</ul> : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="flex items-center justify-between gap-3 border-t border-line px-5 py-4">
                <span className="text-[13px] text-muted">{chosen.size} clients will be imported, all in one go (all or nothing).</span>
                <Button
                  type="button"
                  disabled={pending || chosen.size === 0}
                  onClick={() =>
                    start(async () => {
                      setError(null);
                      const r = await runImportAction(candidates.filter((c) => chosen.has(c.key)));
                      if ("error" in r) setError(r.error);
                      else setDone(r.imported);
                    })
                  }
                >
                  {pending ? "Importing…" : `Import ${chosen.size} clients`}
                </Button>
              </div>
            </>
          ) : null}
        </Card>
      ) : null}
    </div>
  );
}

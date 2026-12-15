"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { analyzeWorkbookAction, existingClientsAction, finishImportAction, importPartAction, type ImportPartResult } from "@/app/(app)/clients/import/actions";
import { DocumentRows, DropZone, type PickedFile } from "@/components/documents/DropDocuments";
import { uploadDocument } from "@/components/documents/upload";
import { Button, ButtonLink, Card, CardHeader, cx, Pill, type PillTone } from "@/components/ui/basics";
import { FormMessage, Input, Select } from "@/components/ui/form";
import { planSummary, type PlanContext } from "@/lib/clients/plan";
import { documentProblem } from "@/lib/documents";
import { guessDocuments, type DroppedDocument } from "@/lib/import/documents";
import {
  buildCandidates,
  checkAgainstExisting,
  defaultValueMaps,
  distinctEnumValues,
  ENUM_FIELDS,
  ENUM_OPTIONS,
  IMPORT_FIELDS,
  mergeCandidates,
  suggestMapping,
  suggestSheetService,
  type Candidate,
  type ColumnMapping,
  type EnumField,
  type ImportField,
  type ImportLookups,
  type ValueMaps,
} from "@/lib/import/clients";
import type { SheetData } from "@/lib/import/types";
import { buildImportPlan, WORK_STATE_LABELS, type WorkState } from "@/lib/import/work";
import { formatDate } from "@/lib/tax-rules/dates";

const STATUS: Record<Candidate["status"], { label: string; tone: PillTone }> = {
  new: { label: "New", tone: "green" },
  possible_duplicate: { label: "Check: same name", tone: "amber" },
  duplicate: { label: "Duplicate", tone: "red" },
  invalid: { label: "Can't import", tone: "red" },
};

const ENUM_LABEL: Record<EnumField, string> = {
  legal_form: "Legal form",
  client_type: "Licence type",
  tax_treatment: "Tax treatment",
  status: "Client status",
  services: "Service",
  work_status: "Work status",
  owner: "Account owner",
};

/** How many clients one call saves (the server takes at most 25). */
const PART = 20;

/** One sheet of the file: used or not, its columns, and the service its rows are about when it has no service column. */
interface SheetChoice {
  use: boolean;
  mapping: ColumnMapping;
  service: string | null;
}

/** The words of every sheet in use, together: "CTR SUBMITTED" is matched once for the whole file. */
function wordsOf(list: readonly SheetData[], choices: readonly SheetChoice[]): Partial<Record<EnumField, string[]>> {
  const all: Partial<Record<EnumField, string[]>> = {};
  list.forEach((s, i) => {
    const c = choices[i];
    if (!c?.use) return;
    const found = distinctEnumValues(s, c.mapping);
    for (const f of ENUM_FIELDS) if (found[f]?.length) all[f] = [...new Set([...(all[f] ?? []), ...(found[f] ?? [])])].sort((a, b) => a.localeCompare(b));
  });
  return all;
}

/** Our suggestions, with a person's own choices on top. */
function mapsOf(words: Partial<Record<EnumField, string[]>>, picked: ValueMaps, lookups: ImportLookups): ValueMaps {
  const suggested = defaultValueMaps(words, lookups);
  return Object.fromEntries(ENUM_FIELDS.map((f) => [f, { ...suggested[f], ...picked[f] }]));
}

export function ImportWizard({ ctx, staff }: { ctx: PlanContext; staff: { value: string; label: string }[] }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [sheets, setSheets] = useState<SheetData[] | null>(null);
  const [choices, setChoices] = useState<SheetChoice[]>([]);
  const [open, setOpen] = useState(0);
  // the columns are filled in for you; the full list opens only to change something
  const [editing, setEditing] = useState(false);
  // a person's own choices for the words in the file; the suggestions fill the rest
  const [picked, setPicked] = useState<ValueMaps>({});
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<ImportPartResult | null>(null);
  // documents dropped with the file: each goes to its client right after the client is saved
  const [docFiles, setDocFiles] = useState<Map<string, File>>(new Map());
  const [docs, setDocs] = useState<DroppedDocument[]>([]);
  const [docProgress, setDocProgress] = useState<{ done: number; total: number } | null>(null);
  const [docResult, setDocResult] = useState<{ uploaded: number; ticked: number; failed: { name: string; error: string }[] } | null>(null);

  const services = useMemo(() => ctx.services.filter((s) => s.enabled), [ctx.services]);
  const lookups = useMemo<ImportLookups>(() => ({ services, staff }), [services, staff]);

  const enumValues = useMemo(() => wordsOf(sheets ?? [], choices), [sheets, choices]);
  const suggestedWords = useMemo(() => defaultValueMaps(enumValues, lookups), [enumValues, lookups]);
  const valueMaps = useMemo<ValueMaps>(() => mapsOf(enumValues, picked, lookups), [enumValues, lookups, picked]);
  // only the words we couldn't read are asked about (they stay in the list once chosen)
  const unread = (field: EnumField) => (enumValues[field] ?? []).filter((v) => !suggestedWords[field]?.[v]);
  const askFields = ENUM_FIELDS.filter((f) => unread(f).length > 0);

  const plans = useMemo(() => new Map((candidates ?? []).map((c) => [c.key, buildImportPlan(c.work, c.client, ctx)])), [candidates, ctx]);

  // the clients a document can be for: the ones in the preview that can be imported
  const targets = useMemo(
    () => (candidates ?? []).filter((c) => c.status !== "duplicate" && c.status !== "invalid").map((c) => ({ key: c.key, name: c.client.legal_name, licenceExpiry: c.client.trade_license_expiry })),
    [candidates],
  );
  const docClient = (d: DroppedDocument) => (d.client && targets.some((t) => t.key === d.client) ? d.client : null);
  const uploadable = (d: DroppedDocument) => {
    const file = docFiles.get(d.id);
    return file !== undefined && documentProblem(file) === null;
  };
  const docsToSend = docs.filter((d) => uploadable(d) && docClient(d) !== null && chosen.has(docClient(d) as string));
  function addDocs(files: PickedFile[]) {
    setDocFiles((m) => new Map([...m, ...files.map((f) => [f.id, f.file] as const)]));
    setDocs((list) => [...list, ...guessDocuments(files.map((f) => ({ id: f.id, path: f.path, name: f.file.name })), targets)]);
  }

  const sheet = sheets?.[open];
  const choice = choices[open];
  const used = choices.filter((c) => c.use);
  const ready = used.length > 0 && used.every((c) => c.mapping.includes("legal_name"));

  function change(i: number, patch: Partial<SheetChoice>) {
    setChoices((all) => all.map((c, k) => (k === i ? { ...c, ...patch } : c)));
    setCandidates(null);
  }

  function optionsFor(field: EnumField): { value: string; label: string }[] {
    if (field === "services") return services.map((s) => ({ value: s.code, label: `${s.code} ${s.shortName}` }));
    if (field === "owner") return staff;
    if (field === "work_status") return (ENUM_OPTIONS.work_status as readonly WorkState[]).map((o) => ({ value: o, label: WORK_STATE_LABELS[o] }));
    return ENUM_OPTIONS[field].map((o) => ({ value: o, label: o.replace(/_/g, " ") }));
  }

  async function preview(list: SheetData[], ch: SheetChoice[] = choices, maps: ValueMaps = valueMaps) {
    const merged = mergeCandidates(list.flatMap((s, i) => (ch[i]?.use ? [buildCandidates(s, ch[i].mapping, maps, ch[i].service)] : [])));
    const checked = checkAgainstExisting(merged, await existingClientsAction());
    setCandidates(checked);
    // a client with the same name as one in the app is never ticked by itself
    setChosen(new Set(checked.filter((c) => c.status === "new").map((c) => c.key)));
  }

  async function run(list: Candidate[]) {
    const total: ImportPartResult = { imported: [], failed: [] };
    setProgress({ done: 0, total: list.length });
    // one notification each for whoever got clients or work; a problem here never hides the result
    const finish = () => finishImportAction(total.imported.map((c) => c.clientId), total.failed.length).catch(() => undefined);
    for (let i = 0; i < list.length; i += PART) {
      let part: ImportPartResult | { error: string };
      try {
        part = await importPartAction(list.slice(i, i + PART));
      } catch {
        part = { error: "The connection was lost." };
      }
      if ("error" in part) {
        if (total.imported.length > 0) void finish();
        setError(`${part.error} ${total.imported.length} of ${list.length} clients are saved. Press Preview again to carry on: the saved ones are skipped.`);
        setProgress(null);
        setCandidates(null);
        return;
      }
      total.imported.push(...part.imported);
      total.failed.push(...part.failed);
      setProgress({ done: Math.min(i + PART, list.length), total: list.length });
    }
    await finish();
    setProgress(null);
    await uploadDocs(total);
    setResult(total);
  }

  /** The dropped documents, to the clients that were just saved (the checklists tick as usual). */
  async function uploadDocs(saved: ImportPartResult) {
    if (docs.length === 0) return;
    const ids = new Map(saved.imported.map((c) => [c.key, c.clientId]));
    const out = { uploaded: 0, ticked: 0, failed: [] as { name: string; error: string }[] };
    const todo = docs.filter((d) => uploadable(d) && docClient(d) !== null && ids.has(docClient(d) as string));
    for (const d of docsToSend) if (!todo.includes(d)) out.failed.push({ name: d.name, error: "its client wasn't saved" });
    setDocProgress({ done: 0, total: todo.length });
    const queue = [...todo];
    let done = 0;
    await Promise.all(
      Array.from({ length: 3 }, async () => {
        for (let d = queue.shift(); d; d = queue.shift()) {
          const file = docFiles.get(d.id) as File;
          const r = await uploadDocument(file, { clientId: ids.get(docClient(d) as string) as string, docType: d.type, expiryDate: d.expiry }).catch(() => ({ error: "The connection was lost." }));
          if ("error" in r) out.failed.push({ name: d.name, error: r.error });
          else {
            out.uploaded += 1;
            out.ticked += r.ticked.length;
          }
          done += 1;
          setDocProgress({ done, total: todo.length });
        }
      }),
    );
    setDocProgress(null);
    setDocResult(out);
  }

  if (result) {
    const tasks = result.imported.reduce((n, c) => n + c.tasks, 0);
    const repeats = result.imported.reduce((n, c) => n + c.repeats, 0);
    const n = result.imported.length;
    return (
      <Card className="space-y-4 p-6">
        <FormMessage tone="success">
          {n} {n === 1 ? "client" : "clients"} imported. Work set up: {planSummary(tasks, repeats)}.
        </FormMessage>
        {docResult ? (
          <FormMessage tone={docResult.failed.length ? "error" : "success"}>
            {docResult.uploaded} {docResult.uploaded === 1 ? "document" : "documents"} uploaded to {docResult.uploaded === 1 ? "its client" : "their clients"}
            {docResult.ticked > 0 ? `, ${docResult.ticked} checklist ${docResult.ticked === 1 ? "line" : "lines"} ticked` : ""}.
            {docResult.failed.length > 0 ? ` ${docResult.failed.length} not uploaded: ${docResult.failed.map((f) => `${f.name} (${f.error})`).join("; ")}. Upload them on the client's Documents tab.` : ""}
          </FormMessage>
        ) : null}
        {result.failed.length > 0 ? (
          <div className="rounded-[10px] bg-amber-bg px-3.5 py-3 text-[13px] text-amber-fg" data-testid="import-failed">
            <p className="font-medium">{result.failed.length} {result.failed.length === 1 ? "client wasn't" : "clients weren't"} saved. Fix them in the file and upload it again: the saved ones are skipped.</p>
            <ul className="mt-1 list-disc pl-5">{result.failed.map((f) => <li key={f.key}>{f.name}: {f.error}</li>)}</ul>
          </div>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <ButtonLink href="/clients" variant="primary">Go to the client list</ButtonLink>
          <ButtonLink href="/tasks">See the tasks</ButtonLink>
        </div>
      </Card>
    );
  }

  const step = ready ? (askFields.length > 0 ? 4 : 3) : 3;
  const missingName = choices.some((c) => c.use && !c.mapping.includes("legal_name"));

  return (
    <div className="space-y-5">
      {error ? <FormMessage tone="error">{error}</FormMessage> : null}

      <Card>
        <CardHeader
          title="1. Choose the file"
          subtitle="Use the team's own tracker as it is (every sheet is read), or download the template, fill it in and upload it."
        />
        <form
          className="flex flex-wrap items-center gap-3 p-5"
          action={(fd) =>
            start(async () => {
              setError(null);
              const r = await analyzeWorkbookAction(fd);
              if ("error" in r) return setError(r.error);
              const found = r.sheets.map((s) => {
                const mapping = suggestMapping(s);
                return { use: s.rows.length > 0 && mapping.includes("legal_name"), mapping, service: suggestSheetService(s, mapping, lookups) };
              });
              setSheets(r.sheets);
              setChoices(found);
              setOpen(Math.max(0, found.findIndex((c) => c.use)));
              setEditing(false);
              setPicked({});
              setCandidates(null);
              // everything is filled in already: show the clients straight away
              if (found.some((c) => c.use)) await preview(r.sheets, found, mapsOf(wordsOf(r.sheets, found), {}, lookups));
            })
          }
        >
          <Input name="file" type="file" accept=".xlsx,.xls,.csv" className="max-w-sm pt-1.5" aria-label="Excel file" required />
          <Button type="submit" variant="secondary" disabled={pending}>{pending && !sheets ? "Reading…" : "Read the file"}</Button>
        </form>
      </Card>

      {sheets && sheet && choice ? (
        <Card>
          <CardHeader
            title="2. What goes where"
            subtitle="Filled in for you from your file's headings: one choice per column, never per company. Change something only if it's wrong."
            action={
              <Button type="button" variant="ghost" onClick={() => setEditing((e) => !e)} aria-expanded={editing || missingName}>
                {editing ? "Done" : "Change"}
              </Button>
            }
          />
          <div className="space-y-4 p-5">
            <ul className="flex flex-wrap gap-2" aria-label="Sheets in the file">
              {sheets.map((s, i) => (
                <li key={s.name} className={cx("flex items-center gap-2 rounded-[10px] border px-3 py-2 text-[13px]", i === open ? "border-ink bg-card" : "border-line bg-canvas")}>
                  <input type="checkbox" aria-label={`Use the sheet ${s.name}`} checked={choices[i]?.use ?? false} onChange={(e) => change(i, { use: e.target.checked })} />
                  <button type="button" className="font-medium hover:underline" aria-pressed={i === open} onClick={() => setOpen(i)}>{s.name}</button>
                  <span className="text-[12px] text-muted">{s.rows.length} rows</span>
                </li>
              ))}
            </ul>
            {!choice.use ? (
              <p className="text-[13px] text-muted">“{sheet.name}” isn&apos;t imported. Tick it to use it.</p>
            ) : (
              <>
                {!choice.mapping.includes("services") ? (
                  <label className="flex flex-wrap items-center gap-2 text-[13px]">
                    Every row on this sheet is about
                    <Select aria-label={`Service for the sheet ${sheet.name}`} className="w-auto min-w-56" value={choice.service ?? ""} onChange={(e) => change(open, { service: e.target.value || null })}>
                      <option value="">no service: just the client&apos;s details</option>
                      {services.map((s) => <option key={s.code} value={s.code}>{s.code} {s.shortName}</option>)}
                    </Select>
                  </label>
                ) : null}
                {!editing && !missingName ? (
                  <ColumnSummary headers={sheet.headers} mapping={choice.mapping} />
                ) : (
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {sheet.headers.map((h, col) => (
                    <label key={`${h}-${col}`} className={cx("block rounded-[10px] border p-3", choice.mapping[col] === "skip" ? "border-divider bg-canvas" : "border-line")}>
                      <span className="block truncate text-[13px] font-medium" title={h}>{h}</span>
                      <span className="block truncate text-[12px] text-muted">e.g. {String(sheet.rows.find((r) => r.cells[col] !== null)?.cells[col] ?? "empty")}</span>
                      <Select
                        className="mt-2 h-9"
                        value={choice.mapping[col] ?? "skip"}
                        onChange={(e) => change(open, { mapping: choice.mapping.map((f, k) => (k === col ? (e.target.value as ImportField) : f)) })}
                        aria-label={`Field for ${h}`}
                      >
                        {Object.entries(IMPORT_FIELDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                      </Select>
                    </label>
                  ))}
                </div>
                )}
              </>
            )}
            {used.length === 0 ? <FormMessage tone="error">Tick at least one sheet.</FormMessage> : null}
            {choices.map((c, i) => (c.use && !c.mapping.includes("legal_name") ? <FormMessage key={sheets[i]?.name} tone="error">Choose which column of “{sheets[i]?.name}” holds the company names.</FormMessage> : null))}
          </div>
        </Card>
      ) : null}

      {ready && step === 4 ? (
        <Card>
          <CardHeader
            title="3. Words we couldn't read"
            subtitle="Everything else in your file was matched for you. Choose what these mean, or leave them empty: you can fill them in on the client later."
          />
          <div className="space-y-5 p-5">
            {askFields.map((field) => {
              const unknown = unread(field).filter((v) => !valueMaps[field]?.[v]).length;
              return (
                <div key={field}>
                  <p className="mb-2 flex items-center gap-2 text-[13px] font-medium">
                    {ENUM_LABEL[field]} {unknown > 0 ? <Pill tone="amber">{unknown} left</Pill> : null}
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                    {unread(field).map((v) => (
                      <label key={v} className="flex items-center gap-2 text-[13px]">
                        <span className="w-40 shrink-0 truncate" title={v}>“{v}”</span>
                        <Select
                          className={cx("h-9", !valueMaps[field]?.[v] && "border-yellow-line bg-yellow-bg")}
                          aria-label={`${ENUM_LABEL[field]} for ${v}`}
                          value={valueMaps[field]?.[v] ?? ""}
                          onChange={(e) => {
                            const value = e.target.value || null;
                            setPicked((p) => ({ ...p, [field]: { ...p[field], [v]: value } }));
                            setCandidates(null);
                          }}
                        >
                          <option value="">Leave empty</option>
                          {optionsFor(field).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                        </Select>
                      </label>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      ) : null}

      {sheets && ready ? (
        <Card>
          <CardHeader
            title={`${step}. Preview and import`}
            subtitle="A client on several rows or sheets becomes one. Clients already in the app (same TRN or licence number) can't be imported twice."
            action={
              <Button type="button" variant="secondary" disabled={pending} onClick={() => start(async () => { setError(null); await preview(sheets); })}>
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
              <div className="mt-3 max-h-[480px] overflow-auto">
                <table className="w-full min-w-[760px] text-left text-[13px]">
                  <thead className="sticky top-0 border-b border-line bg-card text-[12px] text-muted">
                    <tr>
                      <th className="w-10 px-5 py-2">
                        <input
                          type="checkbox"
                          aria-label="Choose all new clients"
                          checked={candidates.some((c) => c.status === "new") && candidates.every((c) => c.status !== "new" || chosen.has(c.key))}
                          onChange={(e) => setChosen(new Set(e.target.checked ? candidates.filter((c) => c.status === "new").map((c) => c.key) : []))}
                        />
                      </th>
                      <th className="px-3 py-2 font-medium">Client</th><th className="px-3 py-2 font-medium">Work to set up</th><th className="px-3 py-2 font-medium">Result</th>
                    </tr>
                  </thead>
                  <tbody>
                    {candidates.map((c) => {
                      const blocked = c.status === "duplicate" || c.status === "invalid";
                      const plan = plans.get(c.key);
                      const messages = [...c.messages, ...(blocked ? [] : (plan?.notes ?? []))];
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
                          <td className="px-3 py-2">
                            <span className="font-medium">{c.client.legal_name || "(no name)"}</span>
                            <span className="block text-[12px] tabular-nums text-muted">{[c.client.ct_trn, c.client.vat_trn, c.client.trade_license_no].filter(Boolean).join(" · ") || "No TRN or licence number"}</span>
                            <span className="block text-[12px] text-faint">{c.from.join(" · ")}</span>
                          </td>
                          <td className="px-3 py-2 text-muted">
                            {blocked || !plan || plan.plan.rows.length === 0 ? "Nothing" : (
                              <ul className="space-y-0.5">{plan.plan.rows.map((r) => <li key={`${r.serviceId}-${r.kind}`}>{r.title}{r.deadline ? ` · due ${formatDate(r.deadline.date)}` : ""}</li>)}</ul>
                            )}
                          </td>
                          <td className="px-3 py-2">
                            <Pill tone={STATUS[c.status].tone}>{STATUS[c.status].label}</Pill>
                            {messages.length ? (
                              <ul className="mt-1 space-y-0.5 text-[12px] text-muted">
                                {messages.slice(0, 4).map((m) => <li key={m}>{m}</li>)}
                                {messages.length > 4 ? <li>and {messages.length - 4} more</li> : null}
                              </ul>
                            ) : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <section className="space-y-3 border-t border-line px-5 py-4" aria-labelledby="import-docs">
                <div>
                  <h3 id="import-docs" className="text-[14px] font-semibold">Documents (optional)</h3>
                  <p className="text-[12.5px] text-muted">Trade licences, IDs, certificates… They go to each client as it is saved, and tick its checklist.</p>
                </div>
                <DropZone
                  onFiles={addDocs}
                  disabled={Boolean(progress || docProgress)}
                  hint="Each file goes to the client whose name is on its folder or in its file name (e.g. “Sunrise Bakery – Trade Licence.pdf”). What it is comes from its name too. Check them below before importing."
                />
                {docs.length > 0 ? (
                  <>
                    <p className="text-[12.5px] text-muted" aria-live="polite">
                      {docs.length} {docs.length === 1 ? "document" : "documents"}: {docs.filter((d) => docClient(d) !== null).length} matched to a client
                      {docs.some((d) => docClient(d) === null) ? `, ${docs.filter((d) => docClient(d) === null).length} to choose (yellow)` : ""}
                      {docs.some((d) => docClient(d) !== null && !chosen.has(docClient(d) as string)) ? `. Documents of clients that aren't ticked above aren't uploaded` : ""}.
                    </p>
                    <DocumentRows
                      docs={docs.map((d) => ({ ...d, client: docClient(d) }))}
                      files={docFiles}
                      clients={targets.map((t) => ({ key: t.key, name: t.name }))}
                      disabled={Boolean(progress || docProgress)}
                      onChange={(id, patch) => setDocs((list) => list.map((d) => (d.id === id ? { ...d, ...patch } : d)))}
                      onRemove={(id) => setDocs((list) => list.filter((d) => d.id !== id))}
                    />
                  </>
                ) : null}
              </section>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-4">
                <span className="text-[13px] text-muted" aria-live="polite">
                  {docProgress ? `Uploading documents: ${docProgress.done} of ${docProgress.total}. Keep this page open.` : progress ? `Saving: ${progress.done} of ${progress.total} clients. Keep this page open.` : "Nothing is sent to clients. Work goes to each client's account owner (or to you, when there is none)."}
                </span>
                <Button type="button" disabled={pending || chosen.size === 0} onClick={() => start(async () => { setError(null); await run(candidates.filter((c) => chosen.has(c.key))); })}>
                  {progress || docProgress ? "Importing…" : `Import ${chosen.size} ${chosen.size === 1 ? "client" : "clients"}${docsToSend.length ? ` and ${docsToSend.length} ${docsToSend.length === 1 ? "document" : "documents"}` : ""}`}
                </Button>
              </div>
            </>
          ) : null}
        </Card>
      ) : null}

      <p className="text-[12px] text-muted">
        Old invoices aren&apos;t brought in: invoice numbers must have no gaps. Keep what is still owed in the Notes column. One client at a time? <Link href="/clients/new" className="underline">Add a client</Link>.
      </p>
    </div>
  );
}

/** What each column becomes, in a few lines: the columns kept in the notes and the ones left out are grouped. */
function ColumnSummary({ headers, mapping }: { headers: string[]; mapping: ColumnMapping }) {
  const named = (field: ImportField) => headers.filter((h, col) => mapping[col] === field && h.trim() !== "");
  const kept = named("extra");
  const left = named("skip");
  return (
    <div className="space-y-2 text-[13px]" data-testid="column-summary">
      <ul className="grid gap-x-8 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
        {headers.map((h, col) => {
          const field = mapping[col] ?? "skip";
          if (field === "skip" || field === "extra") return null;
          return (
            <li key={`${h}-${col}`} className="flex min-w-0 gap-1.5">
              <span className="truncate text-muted" title={h}>{h}</span>
              <span aria-hidden className="text-faint">→</span>
              <span className="truncate font-medium">{IMPORT_FIELDS[field]}</span>
            </li>
          );
        })}
      </ul>
      {kept.length > 0 ? <p className="text-muted">Kept in each client&apos;s notes, with the heading (the app has no box for them): {kept.join(", ")}</p> : null}
      {left.length > 0 ? <p className="text-faint">Left out: {left.join(", ")}</p> : null}
    </div>
  );
}

'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  approveCalculationAction,
  clientRecordOffer,
  returnCalculationAction,
  saveCalculationAction,
  saveToClientRecordAction,
  submitCalculationAction,
  takeBackCalculationAction,
  type CalcActionResult,
  type ClientChoice,
  type RecordField,
  type ReturnChoice,
} from '@/app/(app)/calculator/actions';
import { uploadDocument } from '@/components/documents/upload';
import { applyCalculatorSettings } from '@/lib/calculator/apply';
import type { StaffEdit } from '@/lib/calculator/edits';
import type { CurrencyChoice } from '@/lib/calculator/engine/currency';
import { extractFromDocument, extractFromGrids, parseFile, RefusedFileError, type Grid } from '@/lib/calculator/engine/parse';
import type { FileKind, ParsedFile, Workspace } from '@/lib/calculator/engine/types';
import { applyParsedFiles, emptyWorkspace, evaluate, glFromFiles } from '@/lib/calculator/engine/workspace';
import { fieldsFromRecord, prefillWorkspace, type CalcType, type ClientRecordPrefill } from '@/lib/calculator/prefill';
import { periodEndFor } from '@/lib/calculator/recompute';
import { CALC_KINDS, flagsFor, stepOf, type CalcKind } from '@/lib/calculator/kinds';
import { openItems } from '@/lib/calculator/result';
import { calculatorSettings } from '@/lib/calculator/rules';
import type { IsoDate } from '@/lib/tax-rules/dates';
import type { TaxRule } from '@/lib/tax-rules/rules';
import { Accounts } from './Accounts';
import { Computation } from './Computation';
import { Deadlines } from './Deadlines';
import { saveFile } from './download';
import { Flags } from './Flags';
import { GlSuggestions } from './GlSuggestions';
import { Header } from './Header';
import { Headline } from './Headline';
import { Profile, type Update } from './Profile';
import { ReviewBar, type CurrentVersion, type ReviewAction } from './ReviewBar';
import { SaveToClient } from './SaveToClient';
import { SettingsView } from './SettingsView';
import { Upload } from './Upload';
import { Vat } from './Vat';
import { VatReturnDetails } from './VatReturnDetails';
import { STATUS_LABEL, VersionsPanel, type VersionRow } from './VersionsPanel';
import './calculator.css';
import './calculator-app.css';


/** "7 profile answers, 2 account lines and 4 flags" */
function listText(parts: [number, string, string][]): string {
  const items = parts.filter(([n]) => n > 0).map(([n, one, many]) => `${n} ${n === 1 ? one : many}`);
  return items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}` : (items[0] ?? '');
}

/** Yellow banner while any question or HIGH/MEDIUM flag is open. */
function NotFinal({ profileNeed, linesNeed, flagsOpen }: { profileNeed: number; linesNeed: number; flagsOpen: number }) {
  const what = listText([
    [profileNeed, 'profile answer', 'profile answers'],
    [linesNeed, 'account line', 'account lines'],
    [flagsOpen, 'flag', 'flags'],
  ]);
  const single = profileNeed + linesNeed + flagsOpen === 1;
  const target = profileNeed ? '#profile' : linesNeed ? '#accounts' : '#flags';
  return (
    <div className="banner">
      <div className="banner-inner" role="status" data-testid="not-final">
        <span>
          <strong>Not final yet.</strong> {what} {single ? 'needs' : 'need'} a person before this figure can be filed.
        </span>
        <a href={target}>
          Review <span aria-hidden="true">→</span>
        </a>
      </div>
    </div>
  );
}

/** A PDF: its text is read in this browser (pdf.js, loaded only when a PDF is added). */
async function parsePdf(buf: ArrayBuffer, name: string) {
  const { readPdfText } = await import('@/lib/calculator/engine/pdftext');
  const r = extractFromDocument(await readPdfText(buf), name);
  r.parsed.size = buf.byteLength;
  return r;
}

const MIME_BY_EXT: Record<string, string> = {
  pdf: 'application/pdf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xls: 'application/vnd.ms-excel',
  csv: 'text/csv',
};

/** The browser sometimes gives no file type (or a generic one): use the extension. */
function withType(f: File): File {
  const ext = f.name.split('.').pop()?.toLowerCase() ?? '';
  const type = MIME_BY_EXT[ext];
  return type && f.type !== type ? new File([f], f.name, { type, lastModified: f.lastModified }) : f;
}

export interface CalculatorTaskInfo {
  id: string;
  type: CalcType;
  clientId: string;
  periodEnd: string | null;
  filed: boolean;
}

export interface CalculatorAppProps {
  /** "task": opened from a CT or VAT return task, saved to it. "standalone": a quick check, never saved. */
  mode: 'task' | 'standalone';
  rules: TaxRule[];
  today: IsoDate;
  userId: string;
  task?: CalculatorTaskInfo;
  record?: ClientRecordPrefill;
  canReview?: boolean;
  current?: (CurrentVersion & { workspace: Workspace; documentIds: string[] }) | null;
  versions?: VersionRow[];
  documents?: { id: string; fileName: string }[];
  /** The quick calculator: corporate tax or VAT (a task's own type wins). */
  kind?: CalcKind;
}

/**
 * The CT & VAT calculator from calculator/ (its App.tsx), moved into the admin panel.
 * FinApt changes: saving goes to Supabase as versions with reviewer sign-off (not the
 * browser's storage); the tax figures come from tax_rules for the period; uploaded files are
 * kept with the client's documents; the client record fills the profile.
 */
export function CalculatorApp(props: CalculatorAppProps) {
  const router = useRouter();
  const type: CalcType = props.task?.type ?? props.kind ?? 'ct';
  const info = CALC_KINDS[type];
  const nav = info.sections;
  const inTask = props.mode === 'task' && !!props.task;

  const initial = useMemo<Workspace>(() => {
    if (props.current) return props.current.workspace;
    if (props.record) return prefillWorkspace(emptyWorkspace(), props.record, type);
    return emptyWorkspace();
    // only on first render: later saves keep the workspace on screen
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [ws, setWs] = useState<Workspace>(initial);
  const [files, setFiles] = useState<ParsedFile[]>([]);
  const grids = useRef(new Map<string, Grid[]>());
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(() => (props.current ? JSON.stringify(props.current.workspace) : ''));
  const [documentIds, setDocumentIds] = useState<string[]>(() => props.current?.documentIds ?? []);
  const [toast, setToast] = useState<string | null>(null);
  const [showVersions, setShowVersions] = useState(false);
  const [missing, setMissing] = useState<StaffEdit[]>([]);
  const [acting, setActing] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  // FinApt: the quick calculator's "Save to a client" (the files read are kept for it)
  const rawFiles = useRef(new Map<string, File>());
  const uploaded = useRef<{ clientId: string; byFile: Map<string, string> } | null>(null);
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveBusy, setSaveBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const current = props.current ?? null;
  const locked = inTask && (props.task!.filed || current?.status === 'in_review' || (current?.status === 'approved' && !unlocked));

  // The tax figures for this period, from tax_rules (applied before the engine calculates).
  const periodEnd = periodEndFor(ws, props.task?.periodEnd ?? null, props.today);
  const settings = useMemo(() => calculatorSettings(props.rules, periodEnd), [props.rules, periodEnd]);
  applyCalculatorSettings(settings);

  const update: Update = useCallback(
    (fn) => {
      if (locked) return;
      setWs((w) => fn(w));
    },
    [locked],
  );
  const gl = useMemo(() => glFromFiles(files, ws.currency), [files, ws.currency]);
  // settings are a dependency: a new period's rules change the result
  const ev = useMemo(() => evaluate(ws, gl), [ws, gl, settings]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = useMemo(() => (inTask ? JSON.stringify(ws) !== saved : false), [inTask, ws, saved]);
  const open = useMemo(() => openItems(ws, ev, type), [ws, ev, type]);
  // what this calculator works from: the accounts (CT) or the sales and purchase registers (VAT)
  const hasData = type === 'vat' ? ev.vat.hasData : ws.tbLines.length > 0 || ws.headline.pbt.value !== undefined;
  const flags = useMemo(() => flagsFor(type, ev.flags), [type, ev.flags]);
  const notFinal = hasData && open.profile + open.lines + open.flags > 0;
  const fromRecord = useMemo(() => fieldsFromRecord(ws, props.record ?? null, type), [ws, props.record, type]);

  // Active tab: the section nearest the top of the screen (a click pins it while the page scrolls there).
  const [active, setActive] = useState('upload');
  const headerRef = useRef<HTMLElement>(null);
  const pinnedUntil = useRef(0);
  useEffect(() => {
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (Date.now() < pinnedUntil.current) return;
        const header = headerRef.current;
        const line = (header && getComputedStyle(header).position === 'sticky' ? header.getBoundingClientRect().bottom : 0) + 24;
        let best: { id: string; top: number } | undefined;
        for (const [id] of nav) {
          const top = document.getElementById(id)?.getBoundingClientRect().top;
          if (top === undefined || top > line) continue;
          if (!best || top > best.top + 1) best = { id, top };
        }
        setActive(best?.id ?? nav[0]![0]);
      });
    };
    onScroll();
    // capture: on laptops the page scrolls inside the app's panel, not the window
    document.addEventListener('scroll', onScroll, { passive: true, capture: true });
    window.addEventListener('resize', onScroll);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('scroll', onScroll, { capture: true });
      window.removeEventListener('resize', onScroll);
    };
  }, [nav]);

  // Toasts disappear after a few seconds.
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(t);
  }, [toast]);

  // Warn before closing with unsaved work.
  useEffect(() => {
    if (!dirty) return;
    const onUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, [dirty]);

  // ───────── Files ─────────

  const addFiles = async (list: File[]) => {
    if (locked) return;
    setBusy(true);
    const added: ParsedFile[] = [];
    const failed: string[] = [];
    const refused: string[] = [];
    const storedIds: string[] = [];
    const notStored: string[] = [];
    for (const raw of list) {
      const f = withType(raw);
      try {
        const buf = await f.arrayBuffer();
        const { parsed, grids: g } = /\.pdf$/i.test(f.name) ? await parsePdf(buf, f.name) : parseFile(buf, f.name);
        grids.current.set(parsed.id, g);
        rawFiles.current.set(parsed.id, f);
        added.push(parsed);
      } catch (e) {
        if (e instanceof RefusedFileError) refused.push(`${f.name}: ${e.message}`);
        else failed.push(f.name);
        continue;
      }
      // FinApt: a file that was read is kept with the client's documents (private storage)
      if (inTask) {
        const kind = added[added.length - 1]?.detected;
        const r = await uploadDocument(f, {
          clientId: props.task!.clientId,
          taskId: props.task!.id,
          docType: kind === 'fs' || kind === 'tb' || kind === 'fs_tb' || kind === 'gl' ? 'Financial Statements' : 'Other',
          tick: kind === 'fs' || kind === 'fs_tb', // a trial balance alone isn't the financial statements
        });
        if ('id' in r) storedIds.push(r.id);
        else notStored.push(f.name);
      }
    }
    const all = [...files, ...added];
    setFiles(all);
    setWs((w) => applyParsedFiles(w, all, 'merge'));
    if (storedIds.length) setDocumentIds((ids) => [...ids, ...storedIds]);
    setBusy(false);
    const messages = [
      ...refused,
      ...(failed.length ? [`Could not read: ${failed.join(', ')}. Is it an Excel or CSV file?`] : []),
      ...(added.length || (!refused.length && !failed.length) ? [`Read ${added.length} file${added.length === 1 ? '' : 's'}.`] : []),
      ...(storedIds.length ? ['Kept with the client’s documents.'] : []),
      ...(notStored.length ? [`Not kept with the client’s documents: ${notStored.join(', ')}. Upload them on the client page.`] : []),
    ];
    setToast(messages.join(' '));
  };

  const changeKind = (id: string, kind: FileKind) => {
    const old = files.find((f) => f.id === id);
    const g = grids.current.get(id);
    if (!old || !g) return;
    let next: ParsedFile;
    // "VAT" uses the VAT parts already read from the file; nothing needs to be read again.
    if (kind === 'ignore' || (kind === 'vatdata' && old.detected !== 'unknown')) next = { ...old, kind };
    else {
      const fresh = extractFromGrids(g, old.name, kind === old.detected ? undefined : kind);
      // Keep the sheet roles from detection: they say what the file holds, whatever type is chosen.
      next = { ...fresh, id: old.id, size: old.size, detected: old.detected, sheets: old.sheets ?? fresh.sheets, kind };
    }
    const all = files.map((f) => (f.id === id ? next : f));
    setFiles(all);
    setWs((w) => applyParsedFiles(w, all, 'replace'));
  };

  /** Currency of the amounts, and AED per 1 unit: everything is converted again from the original files. */
  const changeCurrency = (c: CurrencyChoice) => setWs((w) => applyParsedFiles({ ...w, currency: { ...c, byUser: true } }, files, 'replace'));

  const removeFile = (id: string) => {
    const all = files.filter((f) => f.id !== id);
    grids.current.delete(id);
    rawFiles.current.delete(id);
    setFiles(all);
    setWs((w) => applyParsedFiles(w, all, 'replace'));
  };

  // ───────── Saving and review (FinApt: Supabase versions) ─────────

  const after = (r: CalcActionResult) => {
    setToast(r.ok ? r.message : r.error);
    if (r.ok) router.refresh();
    return r.ok;
  };

  const save = async () => {
    if (!inTask || locked) return;
    setActing(true);
    const r = await saveCalculationAction({ taskId: props.task!.id, workspace: ws, documentIds });
    setActing(false);
    if (!r.ok) {
      setMissing(r.missing ?? []);
      setToast(r.error);
      return;
    }
    setMissing([]);
    setSaved(JSON.stringify(ws));
    setUnlocked(false);
    after(r);
  };

  /** Quick calculator: keep this calculation on a client's CT or VAT return, with its files. */
  const saveToClient = async (client: ClientChoice, ret: ReturnChoice) => {
    setSaveBusy(true);
    setSaveError(null);
    if (uploaded.current?.clientId !== client.id) uploaded.current = { clientId: client.id, byFile: new Map() };
    const kept = uploaded.current.byFile;
    const ids: string[] = [];
    const notStored: string[] = [];
    for (const f of files) {
      const done = kept.get(f.id);
      if (done) {
        ids.push(done);
        continue;
      }
      const raw = rawFiles.current.get(f.id);
      if (!raw) continue;
      const r = await uploadDocument(raw, {
        clientId: client.id,
        taskId: ret.taskId,
        docType: f.detected === 'fs' || f.detected === 'tb' || f.detected === 'fs_tb' || f.detected === 'gl' ? 'Financial Statements' : 'Other',
        tick: f.detected === 'fs' || f.detected === 'fs_tb',
      });
      if ('id' in r) {
        ids.push(r.id);
        kept.set(f.id, r.id);
      } else notStored.push(f.name);
    }
    const r = await saveCalculationAction({ taskId: ret.taskId, workspace: ws, documentIds: ids });
    setSaveBusy(false);
    if (!r.ok) {
      setSaveError(r.error);
      return;
    }
    setSaveOpen(false);
    setToast(`Saved to ${client.name}: ${ret.label}.${notStored.length ? ` Not kept with the client’s documents: ${notStored.join(', ')}.` : ''}`);
    router.push(`/clients/${client.id}?tab=calculations&calc_saved=${r.version ?? ''}`);
  };

  const act = async (kind: ReviewAction, comment?: string) => {
    if (!current) return;
    setActing(true);
    const r =
      kind === 'submit'
        ? await submitCalculationAction(current.id)
        : kind === 'takeBack'
          ? await takeBackCalculationAction(current.id)
          : kind === 'approve'
            ? await approveCalculationAction(current.id)
            : await returnCalculationAction(current.id, comment ?? '');
    setActing(false);
    after(r);
  };

  const saveToRecord = async (fields: RecordField[]) => {
    if (!current) return;
    setActing(true);
    const r = await saveToClientRecordAction(current.id, fields);
    setActing(false);
    after(r);
  };

  // ───────── Exports ─────────

  /** Exports need something to export: a trial balance, a profit figure or VAT registers. */
  const nothingToExport = () => {
    if (hasData) return false;
    setToast(type === 'vat' ? 'Nothing to export yet. Upload the sales and purchase registers first.' : 'Nothing to export yet. Upload a trial balance or financial statements first.');
    return true;
  };

  const exportExcel = async () => {
    if (nothingToExport()) return;
    try {
      const { workingPaper, exportFileName } = await import('@/lib/calculator/engine/export');
      setToast(await saveFile(exportFileName(ws, 'xlsx'), workingPaper(ws, ev), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'));
    } catch {
      setToast('Could not create the Excel file.');
    }
  };

  const exportPdf = async () => {
    if (nothingToExport()) return;
    try {
      const [{ clientReport }, { exportFileName }] = await Promise.all([import('@/lib/calculator/engine/pdf'), import('@/lib/calculator/engine/export')]);
      setToast(await saveFile(exportFileName(ws, 'pdf'), clientReport(ws, ev), 'application/pdf'));
    } catch {
      setToast('Could not create the PDF.');
    }
  };

  const resolveFlag = (key: string, note: string | null) =>
    update((w) => {
      const resolved = { ...w.resolved };
      if (note === null) delete resolved[key];
      else resolved[key] = { note, at: new Date().toISOString() };
      return { ...w, resolved };
    });

  const status = inTask ? (current ? `version ${current.version} · ${STATUS_LABEL[current.status].toLowerCase()}` : 'not saved yet') : 'quick check, not saved';
  const badge = info.badge;
  const title = info.title;

  return (
    <div className="calc" data-kind={type}>
      <header className="app-header" ref={headerRef}>
        <Header
          ws={ws}
          ev={ev}
          dirty={dirty}
          badge={badge}
          kind={type}
          title={title}
          status={status}
          onSave={inTask ? (!locked ? save : undefined) : () => setSaveOpen(true)}
          saveLabel={inTask ? undefined : 'Save to a client'}
          saving={acting}
          onVersions={inTask ? () => setShowVersions(true) : undefined}
          onExcel={exportExcel}
          onPdf={exportPdf}
        />
        <nav className="nav" aria-label="Calculator sections">
          <div className="nav-inner">
            {nav.map(([id, label]) => {
              const count = id === 'profile' ? open.profile : id === 'flags' ? open.flags : 0;
              const what = id === 'profile' ? 'unanswered' : 'open HIGH and MEDIUM flags';
              return (
                <a
                  key={id}
                  href={`#${id}`}
                  className={active === id ? 'active' : undefined}
                  aria-current={active === id ? 'location' : undefined}
                  onClick={() => {
                    pinnedUntil.current = Date.now() + 900;
                    setActive(id);
                  }}
                >
                  {label}
                  {count > 0 && (
                    <span className="tab-badge">
                      {count}
                      <span className="visually-hidden"> {what}</span>
                    </span>
                  )}
                </a>
              );
            })}
          </div>
        </nav>
      </header>

      {inTask && (
        <ReviewBar
          current={current}
          dirty={dirty}
          locked={locked}
          filed={props.task!.filed}
          canReview={!!props.canReview}
          userId={props.userId}
          busy={acting}
          missing={missing}
          ruleMissing={settings.missing}
          onUnlock={() => setUnlocked(true)}
          onAction={act}
          loadRecordOffer={() => (current ? clientRecordOffer(current.id) : Promise.resolve([]))}
          onSaveToRecord={saveToRecord}
        />
      )}
      {!inTask && settings.missing.length > 0 && (
        <p className="review-rules small calc-pad">
          No tax rule in force for this period for {settings.missing.length === 1 ? 'one figure' : `${settings.missing.length} figures`}: the calculator’s built-in value is used (see Settings below).
        </p>
      )}

      {notFinal && <NotFinal profileNeed={open.profile} linesNeed={open.lines} flagsOpen={open.flags} />}
      <div id="calc-main" className="calc-main" tabIndex={-1}>
        <fieldset className="calc-lock" disabled={locked} aria-label={locked ? 'Read-only calculation' : undefined}>
          <Upload
            files={files}
            busy={busy}
            onAdd={addFiles}
            onKind={changeKind}
            onRemove={removeFile}
            currency={ws.currency}
            onCurrency={changeCurrency}
            storage={inTask ? 'client' : 'none'}
            stored={props.documents}
            kind={type}
          />
          {type === 'vat' ? (
            <>
              <VatReturnDetails ws={ws} update={update} fromTask={props.task?.periodEnd ?? null} files={files} />
              <Vat ws={ws} ev={ev} update={update} step={stepOf('vat', 'vat')} title="VAT return" />
              <Flags flags={flags} resolved={ws.resolved} onResolve={resolveFlag} step={stepOf('vat', 'flags')} title="Checks" />
            </>
          ) : (
            <>
              <Profile ws={ws} ev={ev} update={update} fromRecord={fromRecord} />
              <Headline ws={ws} ev={ev} update={update} onReset={(k) => setWs((w) => applyParsedFiles({ ...w, headline: { ...w.headline, [k]: {} } }, files, 'merge'))} />
              <Accounts ws={ws} ev={ev} update={update} />
              <div className="pair">
                <GlSuggestions ws={ws} suggestions={ev.glSuggestions} hasGl={gl.length > 0} glCount={gl.length} update={update} />
                <Deadlines ws={ws} ev={ev} update={update} step={stepOf('ct', 'deadlines')} />
              </div>
              <Computation ev={ev} />
              <Flags flags={flags} resolved={ws.resolved} onResolve={resolveFlag} step={stepOf('ct', 'flags')} />
            </>
          )}
        </fieldset>
        <SettingsView settings={settings} kind={type} step={stepOf(type, 'settings')} />
        <p className="footer-note">
          {inTask
            ? 'Files are read in this browser and kept with the client’s documents (private storage). Each save is a version; an approved version is read-only.'
            : `Quick check: files are read in this browser only, and nothing is kept until you use “Save to a client”: it then goes on the client’s ${type === 'vat' ? 'VAT' : 'corporate tax'} return, with the files, and shows in their profile.`}
        </p>
      </div>
      {showVersions && <VersionsPanel versions={props.versions ?? []} onClose={() => setShowVersions(false)} />}
      {saveOpen && (
        <SaveToClient
          kind={type}
          onClose={() => {
            setSaveOpen(false);
            setSaveError(null);
          }}
          onPick={saveToClient}
          busy={saveBusy}
          error={saveError}
        />
      )}
      {toast && (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  );
}

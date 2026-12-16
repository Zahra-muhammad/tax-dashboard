"use client";

import { useEffect, useRef, useState } from "react";
import { Button, cx } from "@/components/ui/basics";
import { Input, Select } from "@/components/ui/form";
import { Icon } from "@/components/ui/icons";
import { DOC_TYPES } from "@/lib/clients/schema";
import { documentProblem } from "@/lib/documents";
import { EXPIRING_TYPES, typedExpiry, updateDocument, type DroppedDocument } from "@/lib/import/documents";
import { dubaiToday, formatDate, isIsoDate } from "@/lib/tax-rules/dates";
import { readExpiryDates } from "./read-dates";

export interface PickedFile {
  id: string;
  file: File;
  /** with its folders when a folder was dropped or chosen */
  path: string;
}

let next = 0;
const picked = (file: File, path: string): PickedFile => ({ id: `f${(next += 1)}`, file, path });

/** Every file in what was dropped, whole folders included (read before the drop event ends). */
async function filesFromDrop(data: DataTransfer): Promise<PickedFile[]> {
  const entries = [...data.items].map((item) => item.webkitGetAsEntry?.() ?? null).filter((e): e is FileSystemEntry => e !== null);
  if (entries.length === 0) return [...data.files].map((f) => picked(f, f.name));
  const out: PickedFile[] = [];
  async function walk(entry: FileSystemEntry, folder: string): Promise<void> {
    if (entry.isFile) {
      const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
      out.push(picked(file, `${folder}${file.name}`));
      return;
    }
    if (!entry.isDirectory) return;
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    // a folder is read in batches (about 100 at a time) until an empty one comes back
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
      if (batch.length === 0) break;
      for (const child of batch) await walk(child, `${folder}${entry.name}/`);
    }
  }
  for (const entry of entries) await walk(entry, "");
  return out;
}

/** Drop files or whole folders here, or choose them. */
export function DropZone({ onFiles, disabled = false, hint }: { onFiles: (files: PickedFile[]) => void; disabled?: boolean; hint: string }) {
  const [over, setOver] = useState(false);
  const filesInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const fromInput = (input: HTMLInputElement) => {
    if (!input.files?.length) return;
    onFiles([...input.files].map((f) => picked(f, f.webkitRelativePath || f.name)));
    input.value = "";
  };
  // once, when the page is ready
  const ready = useRef(false);
  useEffect(() => {
    if (ready.current) return;
    ready.current = true;
    // not in React's list of attributes: set it on the element itself
    if (folderInput.current) folderInput.current.webkitdirectory = true;
    // files picked while the page was still loading: nobody was listening yet, so take them now
    for (const input of [filesInput.current, folderInput.current]) if (input) fromInput(input);
  });
  return (
    <div
      data-testid="drop-documents"
      onDragOver={(e) => {
        if (disabled) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (!disabled) void filesFromDrop(e.dataTransfer).then(onFiles);
      }}
      className={cx(
        "flex flex-col items-center gap-2 rounded-[14px] border-2 border-dashed px-5 py-6 text-center text-[13px] transition-colors",
        over ? "border-azure bg-azure-soft" : "border-line-strong bg-canvas",
        disabled && "opacity-60",
      )}
    >
      <Icon name="file" size={22} />
      <p className="font-medium">Drag documents here: files or whole folders</p>
      <p className="max-w-xl text-[12.5px] text-muted">{hint}</p>
      <div className="mt-1 flex flex-wrap justify-center gap-2">
        <Button type="button" variant="secondary" disabled={disabled} onClick={() => filesInput.current?.click()}>Choose files</Button>
        <Button type="button" variant="ghost" disabled={disabled} onClick={() => folderInput.current?.click()}>Choose a folder</Button>
      </div>
      {/* hidden from screen readers too: the two buttons above open them */}
      <input ref={filesInput} type="file" multiple hidden aria-hidden tabIndex={-1} data-testid="drop-files" onChange={(e) => fromInput(e.currentTarget)} />
      <input ref={folderInput} type="file" multiple hidden aria-hidden tabIndex={-1} data-testid="drop-folder" onChange={(e) => fromInput(e.currentTarget)} />
    </div>
  );
}

export type DocumentChange = Partial<Pick<DroppedDocument, "type" | "client" | "expiry">>;

/**
 * The dropped documents of a page: their files, first guesses, and the expiry dates read from the
 * PDFs (in the background, after the drop). `guess` turns new files into rows; `licenceFor` is a
 * client's trade licence expiry, used when the file itself has no date.
 */
export function useDroppedDocuments(guess: (files: PickedFile[]) => DroppedDocument[], licenceFor: (client: string | null) => string | null) {
  // the files themselves never change once dropped; the rows (state) are what the page shows
  const [files] = useState(() => new Map<string, File>());
  const [docs, setDocs] = useState<DroppedDocument[]>([]);
  const [reading, setReading] = useState(0);
  const read = useRef(new Set<string>());

  function readDates(list: DroppedDocument[]) {
    const todo = list.filter((d) => EXPIRING_TYPES.includes(d.type) && !read.current.has(d.id));
    if (todo.length === 0) return;
    for (const d of todo) read.current.add(d.id);
    setReading((n) => n + 1);
    void readExpiryDates(todo, files)
      .then((found) => setDocs((all) => all.map((d) => (found.has(d.id) ? updateDocument(d, { fileExpiry: found.get(d.id) ?? null }, licenceFor(d.client)) : d))))
      .finally(() => setReading((n) => n - 1));
  }

  return {
    docs,
    files,
    reading: reading > 0,
    add(picked: PickedFile[]) {
      for (const p of picked) files.set(p.id, p.file);
      const fresh = guess(picked);
      setDocs((all) => [...all, ...fresh]);
      readDates(fresh);
    },
    change(id: string, patch: DocumentChange) {
      const doc = docs.find((d) => d.id === id);
      if (!doc) return;
      const next = "expiry" in patch ? typedExpiry(doc, patch.expiry ?? null) : updateDocument(doc, patch, licenceFor(patch.client ?? doc.client));
      setDocs((all) => all.map((d) => (d.id === id ? next : d)));
      // now a passport (say): read its date, if it wasn't read before
      if (patch.type) readDates([next]);
    },
    remove(ids: string[]) {
      setDocs((all) => all.filter((d) => !ids.includes(d.id)));
    },
  };
}

/** Why a dropped file can't be uploaded (its kind or size), or null. */
export function fileProblem(file: File): string | null {
  return documentProblem(file);
}

/**
 * The dropped files, one row each: the client (when there are several), what it is and its expiry.
 * A row without a client is yellow until someone chooses.
 */
export function DocumentRows({
  docs,
  files,
  clients,
  onChange,
  onRemove,
  disabled = false,
  reading = false,
}: {
  docs: DroppedDocument[];
  files: Map<string, File>;
  clients?: { key: string; name: string }[];
  onChange: (id: string, patch: DocumentChange) => void;
  onRemove: (id: string) => void;
  disabled?: boolean;
  /** dates are still being read from the files */
  reading?: boolean;
}) {
  const today = dubaiToday();
  return (
    <ul className="divide-y divide-line rounded-[12px] border border-line" aria-label="Documents ready to upload">
      {docs.map((d) => {
        const file = files.get(d.id);
        const problem = file ? fileProblem(file) : null;
        const folder = d.path.includes("/") ? d.path.slice(0, d.path.lastIndexOf("/")) : "";
        return (
          <li key={d.id} className="grid gap-2 px-4 py-3 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1.2fr)_minmax(0,1fr)_150px_auto] sm:items-center">
            <div className="min-w-0">
              <p className="truncate text-[13px] font-medium" title={d.path}>{d.name}</p>
              {problem ? <p className="text-[12px] text-red-text">{problem} It won&apos;t be uploaded.</p> : folder ? <p className="truncate text-[12px] text-faint">{folder}</p> : null}
            </div>
            {clients ? (
              <Select
                className={cx("h-9", !d.client && "border-yellow-line bg-yellow-bg")}
                aria-label={`Client for ${d.name}`}
                value={d.client ?? ""}
                disabled={disabled}
                onChange={(e) => onChange(d.id, { client: e.target.value || null })}
              >
                <option value="">Choose the client…</option>
                {clients.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
              </Select>
            ) : null}
            <Select className="h-9" aria-label={`Type of ${d.name}`} value={d.type} disabled={disabled} onChange={(e) => onChange(d.id, { type: e.target.value as DroppedDocument["type"] })}>
              {DOC_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </Select>
            <div className="min-w-0">
              <Input className="h-9" type="date" aria-label={`Expiry of ${d.name}`} title="Expiry date (if it has one)" value={d.expiry ?? ""} disabled={disabled} onChange={(e) => onChange(d.id, { expiry: e.target.value || null })} />
              <ExpiryNote doc={d} today={today} reading={reading} />
            </div>
            <button type="button" className="justify-self-end rounded-[8px] px-2 py-1 text-[12px] text-muted hover:bg-hover hover:text-ink" disabled={disabled} onClick={() => onRemove(d.id)}>
              Remove<span className="sr-only"> {d.name}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Under the date: where it came from, that it has expired, or that the file had none. */
function ExpiryNote({ doc, today, reading }: { doc: DroppedDocument; today: string; reading: boolean }) {
  const note = (text: string, tone = "text-faint") => <p className={cx("mt-0.5 text-[11.5px]", tone)}>{text}</p>;
  if (doc.expiry && doc.expiry < today) return note(`Expired on ${isIsoDate(doc.expiry) ? formatDate(doc.expiry) : doc.expiry}: it won't tick the checklist`, "text-red-text");
  if (doc.expiryFrom === "file") return note("Read from the file");
  if (doc.expiryFrom === "client") return note("From the client's details");
  if (!doc.expiry && EXPIRING_TYPES.includes(doc.type)) return note(reading ? "Reading the date…" : "Not found in the file: type it in");
  return null;
}

"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { DocumentRows, DropZone, type PickedFile } from "@/components/documents/DropDocuments";
import { uploadDocument } from "@/components/documents/upload";
import { Button } from "@/components/ui/basics";
import { FormMessage } from "@/components/ui/form";
import { documentProblem } from "@/lib/documents";
import { guessDocuments, type DroppedDocument } from "@/lib/import/documents";

/**
 * Several documents for one client at once: drop them (or a folder), check what each one is, upload.
 * Each one ticks the checklist line it answers, as a single upload does.
 */
export function ClientDropDocuments({ clientId, licenceExpiry }: { clientId: string; licenceExpiry: string | null }) {
  const router = useRouter();
  const [files, setFiles] = useState<Map<string, File>>(new Map());
  const [docs, setDocs] = useState<DroppedDocument[]>([]);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const ok = (d: DroppedDocument) => {
    const f = files.get(d.id);
    return f !== undefined && documentProblem(f) === null;
  };
  const ready = docs.filter(ok);

  function add(picked: PickedFile[]) {
    setMessage(null);
    setFiles((m) => new Map([...m, ...picked.map((p) => [p.id, p.file] as const)]));
    setDocs((list) => [...list, ...guessDocuments(picked.map((p) => ({ id: p.id, path: p.path, name: p.file.name })), null, { key: clientId, name: "", licenceExpiry })]);
  }

  async function upload() {
    const todo = [...ready];
    const ticked = new Set<string>();
    const failed: string[] = [];
    const sent: string[] = [];
    let done = 0;
    setProgress({ done, total: todo.length });
    const queue = [...todo];
    await Promise.all(
      Array.from({ length: 3 }, async () => {
        for (let d = queue.shift(); d; d = queue.shift()) {
          const r = await uploadDocument(files.get(d.id) as File, { clientId, docType: d.type, expiryDate: d.expiry }).catch(() => ({ error: "The connection was lost." }));
          if ("error" in r) failed.push(`${d.name} (${r.error})`);
          else {
            sent.push(d.id);
            for (const t of r.ticked) ticked.add(t);
          }
          setProgress({ done: (done += 1), total: todo.length });
        }
      }),
    );
    setProgress(null);
    // the uploaded ones leave the list; any that failed stay, to try again
    setDocs((list) => list.filter((d) => !sent.includes(d.id)));
    setMessage({
      tone: failed.length ? "error" : "success",
      text:
        `${sent.length} ${sent.length === 1 ? "document" : "documents"} uploaded.` +
        (ticked.size ? ` Ticked on the checklist: ${[...ticked].join(", ")}.` : "") +
        (failed.length ? ` Not uploaded: ${failed.join("; ")}.` : ""),
    });
    router.refresh();
  }

  return (
    <div className="space-y-3">
      {message ? <FormMessage tone={message.tone}>{message.text}</FormMessage> : null}
      <DropZone onFiles={add} disabled={progress !== null} hint="What each one is comes from its file name; check it below. They're stored privately and tick the checklist lines they answer." />
      {docs.length > 0 ? (
        <>
          <DocumentRows
            docs={docs}
            files={files}
            disabled={progress !== null}
            onChange={(id, patch) => setDocs((list) => list.map((d) => (d.id === id ? { ...d, ...patch } : d)))}
            onRemove={(id) => setDocs((list) => list.filter((d) => d.id !== id))}
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[12.5px] text-muted" aria-live="polite">{progress ? `Uploading: ${progress.done} of ${progress.total}. Keep this page open.` : ""}</span>
            <Button type="button" disabled={progress !== null || ready.length === 0} onClick={() => void upload()}>
              {progress ? "Uploading…" : `Upload ${ready.length} ${ready.length === 1 ? "document" : "documents"}`}
            </Button>
          </div>
        </>
      ) : null}
    </div>
  );
}

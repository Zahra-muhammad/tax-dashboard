'use client';

import { useEffect, useRef, useState } from 'react';
import { findReturnsForCalculator, type ClientChoice, type ReturnChoice } from '@/app/(app)/calculator/actions';
import { fmtDate } from '@/lib/calculator/engine/util';
import type { CalcKind } from '@/lib/calculator/kinds';
import { STATUS_LABEL, type VersionRow } from './VersionsPanel';

/**
 * FinApt (user, 9 Dec 2026): a quick calculation can be kept on a client's profile.
 * Find the client, pick its Corporate Tax or VAT return (not filed yet), and the
 * calculation is saved there as a new version, with the files that were read.
 */
export function SaveToClient({
  kind,
  onClose,
  onPick,
  busy,
  error,
}: {
  /** FinApt: the CT calculator saves to Corporate Tax returns, the VAT calculator to VAT returns. */
  kind: CalcKind;
  onClose: () => void;
  onPick: (client: ClientChoice, ret: ReturnChoice) => void;
  busy: boolean;
  error: string | null;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<{ q: string; clients: ClientChoice[] } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const term = q.trim();

  useEffect(() => inputRef.current?.focus(), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (term.length < 2) return;
    let live = true;
    const t = window.setTimeout(async () => {
      const r = await findReturnsForCalculator(term).catch(() => ({ ok: false as const, error: 'The clients couldn’t be read. Please try again.' }));
      if (!live) return;
      if (r.ok) {
        setFound({ q: term, clients: r.clients.map((c) => ({ ...c, returns: c.returns.filter((x) => x.type === kind) })) });
        setFailed(null);
      } else setFailed(r.error);
    }, 200);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [term, kind]);

  // clients with a return to save to first
  const clients = term.length >= 2 && found ? [...found.clients].sort((a, b) => Number(b.returns.length > 0) - Number(a.returns.length > 0)) : [];
  const waiting = term.length >= 2 && found?.q !== term && !failed;

  return (
    <div className="panel-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="panel" role="dialog" aria-modal="true" aria-labelledby="save-to-client-title" data-testid="save-to-client">
        <div className="panel-head">
          <h2 id="save-to-client-title">Save to a client</h2>
          <button type="button" onClick={onClose} disabled={busy}>
            Close
          </button>
        </div>
        <p className="muted small">
          The calculation is saved on the client&rsquo;s {kind === 'vat' ? 'VAT' : 'Corporate Tax'} return as a new version, and the files you read are kept with the client&rsquo;s documents. It
          then shows on the client&rsquo;s profile, under Calculations.
        </p>
        <div className="field" style={{ marginTop: 14 }}>
          <label htmlFor="save-client-q">Client name or TRN</label>
          <input id="save-client-q" ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. Lumen" autoComplete="off" disabled={busy} />
        </div>

        {error ? (
          <p className="confirm" role="alert" style={{ marginTop: 12 }}>
            {error}
          </p>
        ) : null}
        {failed ? (
          <p className="confirm" role="alert" style={{ marginTop: 12 }}>
            {failed}
          </p>
        ) : null}
        {busy ? (
          <p className="muted" role="status" style={{ marginTop: 12 }}>
            Saving…
          </p>
        ) : null}

        {term.length >= 2 && !waiting && !failed && clients.length === 0 ? (
          <p className="muted" style={{ marginTop: 12 }}>
            No client found for &ldquo;{term}&rdquo;.
          </p>
        ) : null}
        {waiting ? (
          <p className="muted" style={{ marginTop: 12 }}>
            Looking…
          </p>
        ) : null}

        <ul className="client-list">
          {clients.map((c) => (
            <li key={c.id} className="client-item">
              <div>
                <strong>{c.name}</strong>
                {c.trns ? <div className="faint small">{c.trns}</div> : null}
              </div>
              {c.returns.length === 0 ? (
                <p className="faint small">
                  No {kind === 'vat' ? 'VAT' : 'Corporate Tax'} return open.{' '}
                  <a href={`/tasks/new?client=${c.id}`} target="_blank" rel="noreferrer" title="Opens in a new tab, so this calculation stays here. Then search again.">
                    Create one (new tab)
                  </a>
                </p>
              ) : (
                <div style={{ display: 'grid', gap: 8 }}>
                  {c.returns.map((r) => (
                    <div key={r.taskId} className="row" style={{ alignItems: 'center' }}>
                      <button type="button" className="primary" disabled={busy} onClick={() => onPick(c, r)} data-task={r.taskId}>
                        Save to {r.label}
                      </button>
                      <span className="faint small">
                        {[r.deadline ? `due ${fmtDate(r.deadline)}` : null, r.calcStatus ? `${STATUS_LABEL[r.calcStatus as VersionRow['status']] ?? r.calcStatus} version saved` : 'nothing saved yet']
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              {c.returns.some((r) => r.calcStatus) ? (
                <p className="faint small">A return that already has a calculation gets this one as its next version.</p>
              ) : null}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

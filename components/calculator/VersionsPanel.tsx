'use client';

import { useEffect, useRef } from 'react';
import { fmtDate } from '@/lib/calculator/engine/util';
import { Pill, type PillKind } from './ui';

export interface VersionRow {
  id: string;
  version: number;
  status: 'draft' | 'in_review' | 'approved' | 'superseded';
  preparedByName: string | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
  reviewComment: string | null;
  createdAt: string;
}

export const STATUS_LABEL: Record<VersionRow['status'], string> = { draft: 'Draft', in_review: 'In review', approved: 'Approved', superseded: 'Superseded' };
const STATUS_PILL: Record<VersionRow['status'], PillKind> = { draft: 'neutral', in_review: 'medium', approved: 'pass', superseded: 'neutral' };

export function StatusPill({ status }: { status: VersionRow['status'] }) {
  return <Pill kind={STATUS_PILL[status]}>{STATUS_LABEL[status]}</Pill>;
}

/**
 * FinApt: every saved version of this task's calculation (replaces the calculator's
 * browser-only client list). Each save is a version; an approved version is read-only and a
 * change after it is saved as a new one. Each version's working papers can be downloaded.
 */
export function VersionsPanel({ versions, onClose }: { versions: VersionRow[]; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="panel-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="panel" role="dialog" aria-modal="true" aria-labelledby="versions-title">
        <div className="panel-head">
          <h2 id="versions-title">Versions</h2>
          <button type="button" ref={closeRef} onClick={onClose}>
            Close
          </button>
        </div>
        {versions.length === 0 ? (
          <p className="muted">Nothing saved yet. Each time you click Save, a new version is kept here.</p>
        ) : (
          <ul className="client-list version-list">
            {versions.map((v) => (
              <li key={v.id} className="client-item" data-testid="version-row">
                <div>
                  <strong>Version {v.version}</strong> <StatusPill status={v.status} />
                  <div className="faint small">
                    Saved {fmtDate(v.createdAt.slice(0, 10))}
                    {v.preparedByName ? ` by ${v.preparedByName}` : ''}
                    {v.reviewedByName && v.reviewedAt ? ` · ${v.status === 'approved' || v.status === 'superseded' ? 'reviewed' : 'sent back'} by ${v.reviewedByName} on ${fmtDate(v.reviewedAt.slice(0, 10))}` : ''}
                  </div>
                  {v.reviewComment && <div className="small">“{v.reviewComment}”</div>}
                </div>
                <div className="row">
                  <a className="small" href={`/api/calculations/${v.id}/xlsx`}>
                    Excel
                  </a>{' '}
                  <a className="small" href={`/api/calculations/${v.id}/pdf`} target="_blank" rel="noreferrer">
                    PDF
                  </a>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

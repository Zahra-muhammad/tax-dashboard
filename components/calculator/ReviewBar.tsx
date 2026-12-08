'use client';

import { useState } from 'react';
import { aed, fmtDate } from '@/lib/calculator/engine/util';
import type { StaffEdit } from '@/lib/calculator/edits';
import type { SettingUse } from '@/lib/calculator/rules';
import { SETTING_INFO } from '@/lib/calculator/engine/settings';
import type { RecordField } from '@/app/(app)/calculator/actions';
import { StatusPill, type VersionRow } from './VersionsPanel';

export interface CurrentVersion extends VersionRow {
  preparedBy: string | null;
}

export type ReviewAction = 'submit' | 'takeBack' | 'approve' | 'return';

const RECORD_LABEL: Record<RecordField, string> = {
  revenue: 'Revenue in this period (last 12 months)',
  taxable_sales: 'Standard-rated sales in this period (last 12 months)',
  sbr: 'Tax treatment (Small Business Relief or standard)',
};

function recordValue(field: RecordField, value: number | string): string {
  if (field === 'sbr') return value === 'sbr' ? 'Small Business Relief' : 'Standard';
  return aed(Number(value) / 100);
}

const SECTION_LABEL: Record<StaffEdit['section'], string> = { accounts: 'Accounts', vat: 'VAT', numbers: 'Headline numbers' };

/**
 * FinApt: where the calculation stands (version, review) and what can be done next.
 * The calculator suggests; staff decide; a second person approves.
 */
export function ReviewBar(props: {
  current: CurrentVersion | null;
  dirty: boolean;
  locked: boolean;
  filed: boolean;
  canReview: boolean;
  userId: string;
  busy: boolean;
  missing: StaffEdit[];
  ruleMissing: SettingUse[];
  onUnlock: () => void;
  onAction: (kind: ReviewAction, comment?: string) => void;
  loadRecordOffer: () => Promise<{ field: RecordField; value: number | string }[]>;
  onSaveToRecord: (fields: RecordField[]) => void;
}) {
  const { current } = props;
  const [returning, setReturning] = useState(false);
  const [comment, setComment] = useState('');
  const [offer, setOffer] = useState<{ field: RecordField; value: number | string }[] | null>(null);
  const [picked, setPicked] = useState<RecordField[]>([]);
  const isPreparer = current?.preparedBy === props.userId;

  const openOffer = async () => {
    const list = await props.loadRecordOffer();
    setOffer(list);
    setPicked([]);
  };

  return (
    <div className="review-bar" data-testid="review-bar">
      <div className="review-row">
        <div className="review-state">
          {current ? (
            <>
              <strong>Version {current.version}</strong> <StatusPill status={current.status} />
              <span className="faint small">
                {' '}
                saved {fmtDate(current.createdAt.slice(0, 10))}
                {current.preparedByName ? ` by ${current.preparedByName}` : ''}
                {current.status === 'approved' && current.reviewedByName ? ` · approved by ${current.reviewedByName}` : ''}
              </span>
            </>
          ) : (
            <strong>Not saved yet</strong>
          )}
          {props.dirty && <span className="warn-text small"> · unsaved changes</span>}
        </div>

        <div className="review-actions">
          {!props.filed && !props.dirty && current?.status === 'draft' && (
            <button type="button" className="primary" disabled={props.busy} onClick={() => props.onAction('submit')}>
              Send for review
            </button>
          )}
          {!props.filed && current?.status === 'in_review' && props.canReview && !isPreparer && (
            <>
              <button type="button" className="primary" disabled={props.busy} onClick={() => props.onAction('approve')}>
                Approve
              </button>
              <button type="button" disabled={props.busy} aria-expanded={returning} onClick={() => setReturning((v) => !v)}>
                Send back
              </button>
            </>
          )}
          {!props.filed && current?.status === 'in_review' && (!props.canReview || isPreparer) && (
            <button type="button" disabled={props.busy} onClick={() => props.onAction('takeBack')}>
              Take back to change it
            </button>
          )}
          {!props.filed && current?.status === 'approved' && props.locked && (
            <button type="button" onClick={props.onUnlock}>
              Make a change (new version)
            </button>
          )}
          {current && !props.dirty && (current.status === 'approved' || current.status === 'draft') && (
            <button type="button" disabled={props.busy} onClick={openOffer}>
              Save to client record
            </button>
          )}
        </div>
      </div>

      {props.filed && <p className="review-note">This return is filed. Its calculation is read-only.</p>}
      {!props.filed && current?.status === 'in_review' && (!props.canReview || isPreparer) && (
        <p className="review-note">With the reviewer. They approve it, or send it back with a comment.</p>
      )}
      {!props.filed && current?.status === 'approved' && (
        <p className="review-note">
          Approved: read-only. The figures are on the task, and it can be marked Filed. A change is saved as a new version, which needs approving again.
        </p>
      )}
      {current?.status === 'draft' && current.reviewComment && (
        <p className="review-comment" role="status" data-testid="review-comment">
          <strong>Sent back{current.reviewedByName ? ` by ${current.reviewedByName}` : ''}:</strong> “{current.reviewComment}”
        </p>
      )}

      {returning && (
        <div className="review-return">
          <label htmlFor="return-comment" className="small">
            What needs changing?
          </label>
          <textarea id="return-comment" rows={3} value={comment} onChange={(e) => setComment(e.target.value)} className={comment.trim() ? undefined : 'need-input'} />
          <div className="review-actions">
            <button
              type="button"
              className="primary"
              disabled={props.busy || !comment.trim()}
              onClick={() => {
                props.onAction('return', comment);
                setReturning(false);
                setComment('');
              }}
            >
              Send back with this comment
            </button>
            <button type="button" onClick={() => setReturning(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {offer && (
        <div className="review-return" data-testid="record-offer">
          {offer.length === 0 ? (
            <p className="small">This calculation has nothing to save to the client record.</p>
          ) : (
            <>
              <p className="small">Tick what to save to the client record. Nothing else changes.</p>
              {offer.map((o) => (
                <label key={o.field} className="inline-check small">
                  <input type="checkbox" checked={picked.includes(o.field)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, o.field] : p.filter((f) => f !== o.field)))} />
                  {RECORD_LABEL[o.field]}: <strong>{recordValue(o.field, o.value)}</strong>
                </label>
              ))}
            </>
          )}
          <div className="review-actions">
            {offer.length > 0 && (
              <button
                type="button"
                className="primary"
                disabled={props.busy || picked.length === 0}
                onClick={() => {
                  props.onSaveToRecord(picked);
                  setOffer(null);
                }}
              >
                Save to client record
              </button>
            )}
            <button type="button" onClick={() => setOffer(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {props.missing.length > 0 && (
        <div className="review-missing" role="alert" data-testid="missing-reasons">
          <strong>Give a reason for each change, then save again:</strong>
          <ul>
            {props.missing.map((m) => (
              <li key={`${m.kind}:${m.key}`}>
                <a href={`#${m.section}`}>{SECTION_LABEL[m.section]}</a>: {m.what}
              </li>
            ))}
          </ul>
        </div>
      )}

      {props.ruleMissing.length > 0 && (
        <p className="review-rules small" data-testid="rule-missing">
          No tax rule in force for this period for:{' '}
          {props.ruleMissing.map((u) => SETTING_INFO.find((s) => s.key === u.setting)?.label ?? u.setting).join(', ')}. The calculator’s built-in value is used. An Admin can add the rule in{' '}
          <a href="/settings/rules">Settings → Tax rules</a>.
        </p>
      )}
    </div>
  );
}

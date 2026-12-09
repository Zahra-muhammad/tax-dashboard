'use client';

import type { Evaluation } from '@/lib/calculator/engine/workspace';
import type { Workspace } from '@/lib/calculator/engine/types';
import { fmtDate, num, pct } from '@/lib/calculator/engine/util';

const REGIME: Record<string, string> = { standard: 'Standard rate', sbr: 'Small Business Relief', qfzp: 'QFZP' };


export function Header(props: {
  ws: Workspace;
  ev: Evaluation;
  dirty: boolean;
  /** FinApt: "CT", "VAT" or "Quick check". */
  badge: string;
  title: string;
  /** FinApt: e.g. "Version 3 · in review". */
  status: string;
  /** FinApt: Save (hidden when read-only); in the quick calculator it opens "Save to a client". */
  onSave?: () => void;
  /** FinApt: the save button's words ("Save to a client" in the quick calculator). */
  saveLabel?: string;
  saving?: boolean;
  /** FinApt: the versions panel (task calculator only). */
  onVersions?: () => void;
  onExcel: () => void;
  onPdf: () => void;
}) {
  const { ws, ev } = props;
  const r = ev.result;
  // Only VAT data (no trial balance and no profit figure): show the VAT result instead of corporate tax 0.
  const vatOnly = ev.vat.hasData && ws.tbLines.length === 0 && ws.headline.pbt.value === undefined;
  const sub = [ws.clientName || 'No client name yet', ws.profile.periodEnd ? `period end ${fmtDate(ws.profile.periodEnd)}` : '', props.dirty ? 'unsaved changes' : props.status].filter(Boolean).join(' · ');
  return (
    <div className="header-inner">
      <div className="brand">
        <span className="logo" aria-hidden="true">
          {props.badge}
        </span>
        <div style={{ minWidth: 0 }}>
          <h1>{props.title}</h1>
          <p className="brand-sub" data-testid="calc-status">{sub}</p>
        </div>
      </div>
      {vatOnly ? (
        <div className="tax-figure" aria-live="polite">
          <span className="label">{ev.vat.payable >= 0 ? 'VAT payable' : 'VAT refundable'}</span>
          <strong className="big" data-testid="tax-figure">
            <span className="cur">AED</span> {num(Math.abs(ev.vat.payable), 2)}
          </strong>
          <span className="sub">
            Output AED {num(ev.vat.outputVat, 2)} · input AED {num(ev.vat.inputRecoverable, 2)} · no trial balance, so no corporate tax
          </span>
        </div>
      ) : (
        <div className="tax-figure" aria-live="polite">
          <span className="label">Corporate tax due</span>
          <strong className="big" data-testid="tax-figure">
            <span className="cur">AED</span> {num(Math.round(r.tax))}
          </strong>
          <span className="sub">
            {REGIME[r.regime]} · taxable AED {num(Math.round(r.taxableAfterLoss))}
            {r.pbt > 0 ? ` · ${pct(r.effectiveRate)} of PBT` : ''}
            {ev.vat.hasData ? ` · VAT ${ev.vat.payable >= 0 ? 'payable' : 'refundable'} AED ${num(Math.abs(ev.vat.payable))}` : ''}
          </span>
        </div>
      )}
      <div className="actions">
        {props.onVersions && (
          <button type="button" onClick={props.onVersions}>
            Versions
          </button>
        )}
        <button type="button" onClick={props.onExcel}>
          Export Excel
        </button>
        <button type="button" onClick={props.onPdf}>
          Export PDF
        </button>
        {props.onSave && (
          <button type="button" className="primary" onClick={props.onSave} disabled={props.saving}>
            {props.saving ? 'Saving…' : (props.saveLabel ?? 'Save')}
          </button>
        )}
      </div>
    </div>
  );
}

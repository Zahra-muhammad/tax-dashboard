'use client';

import { setProfileByUser } from '@/lib/calculator/engine/autofill';
import type { ParsedFile, Workspace } from '@/lib/calculator/engine/types';
import { fmtDate } from '@/lib/calculator/engine/util';
import { stepOf } from '@/lib/calculator/kinds';
import type { Update } from './Profile';
import { CardField, DateInput, Pill, Section } from './ui';

/**
 * FinApt: the VAT calculator's own "Period" section (instead of the corporate tax profile).
 * A VAT return covers a quarter or a month; its end date picks the VAT rate in force
 * (Settings → Tax rules). On a VAT return task the period comes from the task.
 */
/** The period end the uploaded files state, when they agree on one (as the upload list shows it). */
function periodEndInFiles(files: readonly ParsedFile[]): string | undefined {
  const ends = new Set<string>();
  for (const f of files) {
    if (f.kind === 'ignore') continue;
    const end = f.evidence?.find((e) => e.key === 'periodEnd')?.value ?? f.hints?.periodEnd?.value;
    if (typeof end === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(end)) ends.add(end);
  }
  return ends.size === 1 ? [...ends][0] : undefined;
}

export function VatReturnDetails({ ws, update, fromTask, files = [] }: { ws: Workspace; update: Update; fromTask?: string | null; files?: readonly ParsedFile[] }) {
  const p = ws.profile;
  const set = (patch: { clientName?: string; trn?: string; periodStart?: string; periodEnd?: string }) => update((w) => setProfileByUser(w, patch));
  const periodEnd = p.periodEnd ?? fromTask ?? undefined;
  // offered, never filled in by itself (like the client name)
  const fileEnd = periodEndInFiles(files);
  const offerEnd = fileEnd && fileEnd !== p.periodEnd ? fileEnd : undefined;

  return (
    <Section
      id="return-details"
      step={stepOf('vat', 'return-details')}
      title="Return period"
      intro="Who the return is for and the tax period it covers (a quarter or a month). The period's end date picks the VAT rate in force."
    >
      <div className="cgrid">
        <CardField
          label="Client name"
          need={!ws.clientName.trim()}
          note={
            ws.suggestedClientName && ws.suggestedClientName !== ws.clientName.trim() ? (
              <button type="button" className="small suggest-btn" onClick={() => set({ clientName: ws.suggestedClientName })}>
                Use “{ws.suggestedClientName}” from the file
              </button>
            ) : undefined
          }
        >
          {(id) => <input id={id} value={ws.clientName} placeholder="Type the client name" onChange={(e) => set({ clientName: e.target.value })} />}
        </CardField>
        <CardField label="VAT TRN" need={!ws.trn.trim()}>
          {(id) => <input id={id} value={ws.trn} inputMode="numeric" placeholder="15 digits" onChange={(e) => set({ trn: e.target.value })} />}
        </CardField>
        <CardField label="Period start">{(id) => <DateInput id={id} value={p.periodStart} onChange={(v) => set({ periodStart: v })} />}</CardField>
        <CardField
          label="Period end"
          need={!periodEnd}
          pill={!p.periodEnd && fromTask ? <Pill kind="record">from the task</Pill> : undefined}
          note={
            offerEnd ? (
              <button type="button" className="small suggest-btn" onClick={() => set({ periodEnd: offerEnd })}>
                Use {fmtDate(offerEnd)} from the file
              </button>
            ) : !p.periodEnd && fromTask ? (
              `The task's period ends ${fmtDate(fromTask)}.`
            ) : undefined
          }
        >
          {(id) => <DateInput id={id} value={p.periodEnd} onChange={(v) => set({ periodEnd: v })} />}
        </CardField>
      </div>
    </Section>
  );
}

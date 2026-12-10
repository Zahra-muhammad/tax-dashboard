'use client';

import { settingIsFor, type CalcKind } from '@/lib/calculator/kinds';
import { useState } from 'react';
import { SETTING_INFO, formatSetting, settingValue, type SettingInfo } from '@/lib/calculator/engine/settings';
import { fmtDate } from '@/lib/calculator/engine/util';
import type { CalculatorSettings, SettingUse } from '@/lib/calculator/rules';
import { REFERENCE_STATUS_LABEL } from '@/lib/tax-rules/rules';
import { Pill, Section } from './ui';

/** Dates read better as "31 Dec 2029" on screen. */
const show = (s: SettingInfo) => (s.format === 'date' ? fmtDate(String(settingValue(s.key))) : formatSetting(s));

/** The key settings shown before "Show all". */
const KEY_ROWS = ['rate', 'zeroBand', 'lossOffsetCap', 'sbr.revenueLimit', 'sbr.lastPeriodEnd'];

/** FinApt: how far each figure's source has been checked. */
function Status({ u }: { u: SettingUse }) {
  if (u.status === 'missing') return <Pill kind="need" title="No version of this tax rule is in force on this date, so the calculator's built-in value is used.">no rule: built-in value</Pill>;
  if (u.status === 'replaced') return <Pill kind="neutral">not used</Pill>;
  if (!u.rule) return null;
  const flag = REFERENCE_STATUS_LABEL[u.rule.referenceStatus];
  if (flag) return <Pill kind={u.rule.referenceStatus === 'source_missing' ? 'high' : 'medium'}>{flag.toLowerCase()}</Pill>;
  return u.rule.confirmed ? <Pill kind="pass">confirmed</Pill> : <Pill kind="neutral">not yet confirmed</Pill>;
}

/**
 * FinApt change: every figure comes from the tax_rules table (Settings → Tax rules), in the
 * version in force for this period. The calculator's own values in settings.ts are only the
 * fallback, shown as "no rule: built-in value" when no version is in force.
 */
export function SettingsView({ settings, kind = 'ct', step }: { settings: CalculatorSettings; kind?: CalcKind; step?: string }) {
  const [all, setAll] = useState(false);
  // FinApt: each calculator lists its own settings (the VAT calculator only the VAT rate)
  const uses = settings.uses.filter((u) => settingIsFor(kind, u.ruleKey));
  // a short list (the VAT calculator's) is shown whole
  const showAll = all || uses.length <= KEY_ROWS.length;
  const rows = uses.filter((u) => showAll || KEY_ROWS.includes(u.setting));
  const flagged = uses.filter((u) => u.status === 'missing' || (u.rule && !u.rule.confirmed && u.rule.referenceStatus !== 'stated')).length;

  return (
    <Section
      id="settings"
      step={step ?? '10'}
      title="Settings"
      badge={<Pill kind="neutral">from tax rules</Pill>}
      intro={
        <>
          Every rate, threshold and date the calculator uses, from <a href="/settings/rules">Settings → Tax rules</a>, in the version in force for the period ending{' '}
          {fmtDate(settings.periodEnd)}
          {/* FinApt: the late-return penalties are corporate tax ones */}
          {kind === 'ct' ? ` (penalties: the version in force on ${fmtDate(settings.lateFrom)}, the first day a return would be late)` : ''}.
          {flagged > 0 && ` ${flagged} of them still need the tax team to check their source.`}
        </>
      }
    >
      <div className="table-wrap plain">
        <table className="settings-table" id="settings-table">
          <thead>
            <tr>
              <th scope="col">Setting</th>
              <th scope="col">Value</th>
              <th scope="col">Reference</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((u) => {
              const info = SETTING_INFO.find((s) => s.key === u.setting);
              return (
                <tr key={u.setting} data-setting={u.setting}>
                  <td>
                    {info?.label ?? u.setting}
                    <div className="faint small">
                      <code>{u.ruleKey}</code>
                    </div>
                  </td>
                  <td className="val">{info ? show(info) : String(u.value)}</td>
                  <td className="ref">
                    {u.rule ? u.rule.legalReference || 'No legal reference yet' : 'No version in force on this date'}
                    {u.rule && (
                      <div className="faint small">
                        In force from {fmtDate(u.rule.effectiveFrom)}
                        {u.rule.effectiveTo ? ` to ${fmtDate(u.rule.effectiveTo)}` : ''}
                      </div>
                    )}
                    <div>
                      <Status u={u} />
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {uses.length > KEY_ROWS.length && (
        <button type="button" className="link-btn strong" aria-expanded={all} aria-controls="settings-table" onClick={() => setAll((v) => !v)}>
          {all ? 'Show the key settings only' : `Show all ${uses.length} settings`} <span aria-hidden="true">{all ? '↑' : '→'}</span>
        </button>
      )}
    </Section>
  );
}

/**
 * FinApt regression test (10 Dec 2026): a trial balance with VAT and tax accounts in it is still a trial
 * balance, and each of those accounts gets the right corporate tax treatment. Demo data only.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { classifyLines, openQuestions } from '../../lib/calculator/engine/classify';
import { compute } from '../../lib/calculator/engine/compute';
import { workingPaper } from '../../lib/calculator/engine/export';
import { gridsFromWorkbook, parseFile, parseWorkbook, extractFromGrids } from '../../lib/calculator/engine/parse';
import type { Category, TaxLine } from '../../lib/calculator/engine/types';
import { applyParsedFiles, emptyWorkspace, evaluate } from '../../lib/calculator/engine/workspace';
import { TB_ROWS, tbWorkbook } from './fixtures/tb-vat-tax-lines';

type Rows = typeof TB_ROWS;
const BODY = TB_ROWS.slice(4);
const run = (rows: Rows = TB_ROWS, sheet?: string) => {
  const file = parseWorkbook(tbWorkbook(rows, sheet), 'trial-balance.xlsx');
  return { file, ev: evaluate(applyParsedFiles(emptyWorkspace(), [file])) };
};
const withHeader = (head: string[], body: Rows = BODY, sheet?: string) => run([['Demo Gulf Trading LLC'], ['Trial balance'], [], head, ...body] as Rows, sheet);

describe('a trial balance with VAT and tax accounts', () => {
  it('is detected as a trial balance (Corporate Tax), with no VAT data', () => {
    const { file } = run();
    expect(file.detected).toBe('tb');
    expect(file.tb?.lines).toHaveLength(17);
    expect(file.vat).toBeUndefined();
    expect(file.sales).toBeUndefined();
    expect(file.purchases).toBeUndefined();
  });

  it('treats each VAT and tax line correctly', () => {
    const { ev } = run();
    const category = Object.fromEntries(ev.classified.map((l) => [l.account, l.category]));
    expect(category).toMatchObject({
      'Input VAT recoverable': 'balance_sheet',
      'Output VAT payable': 'balance_sheet',
      'VAT control account': 'balance_sheet',
      'Provision for corporate tax': 'balance_sheet',
      'Non-recoverable VAT (expensed)': 'vat_expensed',
      'Excise tax expense': 'normal_expense',
      'Corporate tax expense': 'below_pbt',
      'Client entertainment': 'entertainment_client',
    });

    // Only entertainment (50%) and corporate tax are added back; each line shows account, amount and reason.
    expect(ev.result.addBacks.map((a) => [a.account, a.amount, a.label])).toEqual([
      ['Client entertainment', 10_000, 'Client entertainment (50% not deductible)'],
      ['Corporate tax expense', 60_000, 'Corporate Tax expense – not deductible'],
    ]);
    expect(ev.result.addBacks.every((a) => a.account && a.amount && a.label && a.basis && a.lineKey)).toBe(true);
    expect(ev.result.deductions).toEqual([]);

    const reason = Object.fromEntries(ev.result.noEffect.map((l) => [l.account, [l.balance, l.reason]]));
    expect(reason).toEqual({
      'Input VAT recoverable': [42_500, 'Balance sheet – no CT effect'],
      'Output VAT payable': [-61_250, 'Balance sheet – no CT effect'],
      'VAT control account': [-18_750, 'Balance sheet – no CT effect'],
      'Provision for corporate tax': [-60_000, 'Balance sheet – no CT effect'],
      'Non-recoverable VAT (expensed)': [12_000, 'Non-recoverable VAT – part of the expense, deductible'],
      'Excise tax expense': [15_000, 'Excise tax – business cost, deductible'],
    });
  });

  it('gives the right corporate tax: 673,000 + 60,000 + 10,000 = 743,000 → 33,120', () => {
    const { ev } = run();
    expect(ev.result.startsAfterTax).toBe(true);
    expect(ev.result.startProfit).toBe(673_000);
    expect(ev.result.pbt).toBe(733_000);
    expect(ev.result.taxableIncome).toBe(743_000);
    expect(ev.result.tax).toBe(33_120); // 9% of (743,000 − 375,000)
  });

  it('shows the same working in the Excel working paper', () => {
    const file = parseWorkbook(tbWorkbook(), 'trial-balance.xlsx');
    const ws = applyParsedFiles(emptyWorkspace(), [file]);
    const wb = XLSX.read(workingPaper(ws, evaluate(ws)), { type: 'array' });
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets.Computation!, { header: 1 });
    expect(rows.find((r) => r[0] === 'Step 1')).toMatchObject({ 1: expect.stringContaining('Profit after corporate tax'), 3: 673_000 });
    const text = rows.map((r) => r.join(' ')).join('\n');
    expect(text).toContain('Corporate Tax expense – not deductible — Corporate tax expense');
    expect(text).toContain('Output VAT payable (TB row 9): 61,250.00 credit. Balance sheet – no CT effect');
  });
});

describe('a trial balance is recognised by its shape, not by the words in it', () => {
  const signed = BODY.map((r) => [r[0], r[1], Number(r[2] ?? 0) - Number(r[3] ?? 0)]) as Rows;
  it.each<[string, string[], Rows, string | undefined]>([
    ['Net Debit / Net Credit', ['Code', 'Account', 'Net Debit', 'Net Credit'], BODY, undefined],
    ['Closing Dr / Closing Cr', ['Code', 'Account', 'Closing Dr', 'Closing Cr'], BODY, undefined],
    ['YTD Debit / YTD Credit', ['Code', 'Account', 'YTD Debit', 'YTD Credit'], BODY, undefined],
    ['no debit or credit headings', ['Code', 'Account', '2025', ''], BODY, undefined],
    ['one signed column', ['Code', 'Account', 'Balance'], signed, undefined],
    ['one signed column with no heading', ['Code', 'Account', 'AED'], signed, undefined],
    ['a sheet named VAT', ['Code', 'Account', 'Debit', 'Credit'], BODY, 'VAT'],
  ])('%s', (_name, head, body, sheet) => {
    const { file, ev } = withHeader(head, body, sheet);
    expect(file.detected).toBe('tb');
    expect(file.tb?.lines).toHaveLength(17);
    expect(ev.result.tax).toBe(33_120);
  });

  it('with a VAT summary in the same workbook it is still Corporate Tax (it used to become VAT)', () => {
    const wb = tbWorkbook([['Demo Gulf Trading LLC'], ['Trial balance'], [], ['Code', 'Account', 'Net Debit', 'Net Credit'], ...BODY] as Rows, 'TB');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Period', 'Standard rated supplies', 'Zero rated', 'Exempt', 'Input tax'], ['2025-12-31', 2_500_000, 0, 0, 42_500]]), 'VAT summary');
    const file = parseWorkbook(wb, 'tb-and-vat.xlsx');
    expect(file.detected).toBe('tb');
    expect(file.vat).toHaveLength(1);
    expect(evaluate(applyParsedFiles(emptyWorkspace(), [file])).result.tax).toBe(33_120);
  });

  it('when the list of accounts cannot be read, it asks instead of guessing VAT', () => {
    // one money column, all positive: nobody can tell debit from credit
    const unsigned = BODY.map((r) => [r[0], r[1], Number(r[2] ?? r[3])]) as Rows;
    const wb = tbWorkbook([['Demo Gulf Trading LLC'], ['Accounts'], [], ['Code', 'Account', 'AED'], ...unsigned] as Rows, 'Accounts');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Period', 'Standard rated supplies', 'Zero rated', 'Exempt', 'Input tax'], ['2025-12-31', 2_500_000, 0, 0, 42_500]]), 'VAT summary');
    const file = parseWorkbook(wb, 'unclear.xlsx');
    expect(file.detected).toBe('unknown');
    // nothing is counted until a person chooses
    expect(applyParsedFiles(emptyWorkspace(), [file]).tbLines).toEqual([]);
  });

  it('a person can say "trial balance" for a file that was not clear', () => {
    const short: Rows = [['', 'Cash at bank', 900, null], ['', 'Sales revenue', null, 1_000], ['', 'Office rent', 100, null]] as Rows;
    const wb = tbWorkbook([['Demo'], [], [], ['', 'Account', '', ''], ...short] as Rows);
    expect(parseWorkbook(wb, 'short.xlsx').detected).toBe('unknown');
    const chosen = extractFromGrids(gridsFromWorkbook(wb), 'short.xlsx', 'fs_tb');
    expect(chosen.tb?.lines.map((l) => [l.account, l.balance])).toEqual([['Cash at bank', 900], ['Sales revenue', -1_000], ['Office rent', 100]]);
  });

  it('a real VAT register is still VAT', () => {
    const { parsed } = parseFile(new Uint8Array(readFileSync(join(__dirname, 'fixtures', 'VAT_Test_Pack_Q3_2026.xlsx'))), 'VAT_Test_Pack_Q3_2026.xlsx');
    expect(parsed.detected).toBe('vatdata');
    expect(parsed.tb).toBeUndefined();
    expect(parsed.sales?.length).toBeGreaterThan(0);
    expect(parsed.purchases?.length).toBeGreaterThan(0);
  });

  it('a small sales register (invoice no., TRN, net, VAT 5%) is VAT, whatever the customers are called', () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([
        ['Invoice no', 'Invoice date', 'Customer', 'TRN', 'Net', 'VAT', 'Gross'],
        ['INV-1', '2026-07-01', 'Demo Capital Investments LLC', '100000000000001', 1_000, 50, 1_050],
        ['INV-2', '2026-07-02', 'Demo Rent A Car LLC', '100000000000002', 2_000, 100, 2_100],
      ]),
      'Sales',
    );
    expect(parseWorkbook(wb, 'register.xlsx').detected).toBe('vatdata');
  });
});

describe('VAT, corporate tax and excise accounts under other names', () => {
  const category = (account: string, balance: number): Category =>
    classifyLines([{ key: account, row: 1, sheet: 'TB', account, debit: Math.max(balance, 0), credit: Math.max(-balance, 0), balance, comment: '' }])[0]!.category;

  it.each<[string, number, Category]>([
    ['VAT', 5_000, 'balance_sheet'],
    ['VAT 5%', -5_000, 'balance_sheet'],
    ['VAT on purchases', 5_000, 'balance_sheet'],
    ['VAT on sales', -5_000, 'balance_sheet'],
    ['VAT paid to FTA', 5_000, 'balance_sheet'],
    ['Value added tax', -5_000, 'balance_sheet'],
    ['Input VAT - non-recoverable', 5_000, 'vat_expensed'],
    ['Input VAT blocked', 5_000, 'vat_expensed'],
    ['VAT consultancy fees', 5_000, 'normal_expense'],
    ['VAT penalty', 5_000, 'fines'],
    ['Sales (excl. VAT)', -5_000, 'revenue'],
    ['Corporate tax expense', 5_000, 'below_pbt'],
    ['Provision for corporate tax', 5_000, 'below_pbt'],
    ['Provision for corporate tax', -5_000, 'balance_sheet'],
    ['Deferred tax expense', 5_000, 'below_pbt'],
    ['Deferred tax liability', -5_000, 'balance_sheet'],
    ['Taxation', 5_000, 'below_pbt'],
    ['Corporate tax consultancy fees', 5_000, 'normal_expense'],
    ['Corporate tax late filing penalty', 5_000, 'fines'],
    ['Excise tax expense', 5_000, 'normal_expense'],
    ['Excise tax payable', -5_000, 'balance_sheet'],
    ['Excise tax recoverable', 5_000, 'balance_sheet'],
  ])('%s (%d) → %s', (account, balance, expected) => {
    expect(category(account, balance)).toBe(expected);
  });
});

describe('non-recoverable VAT follows its expense', () => {
  const line = (key: string, category: Category, balance: number, account = key, parentKey?: string): TaxLine => ({ key, account, category, balance, parentKey }) as TaxLine;

  it('is deductible on a normal cost, and nobody is asked when the account says it is non-recoverable', () => {
    const r = compute({ pbt: 1_000_000, lines: [line('v', 'vat_expensed', 1_000, 'Non-recoverable VAT')] });
    expect(r.totalAddBacks).toBe(0);
    expect(r.flags.filter((f) => f.id === 'AB-07')).toEqual([]);
    expect(openQuestions('vat_expensed', undefined, undefined, undefined, 'Non-recoverable VAT')).toEqual([]);
    expect(openQuestions('vat_expensed', undefined, undefined, undefined, 'VAT expensed')).toHaveLength(1);
  });

  it('on client entertainment, 50% of the VAT is added back too', () => {
    const named = compute({ pbt: 1_000_000, lines: [line('v', 'vat_expensed', 1_000, 'Non-recoverable VAT on client entertainment')] });
    expect(named.addBacks.map((a) => [a.ruleId, a.amount])).toEqual([['AB-01', 500]]);
    const inside = compute({ pbt: 1_000_000, lines: [line('e', 'entertainment_client', 21_000, 'Client entertainment'), line('e::vat', 'vat_expensed', 1_000, 'VAT inside Client entertainment', 'e')] });
    expect(inside.totalAddBacks).toBe(10_500); // 50% of 20,000 + 50% of the 1,000 VAT
    const staff = compute({ pbt: 1_000_000, lines: [line('v', 'vat_expensed', 1_000, 'Non-recoverable VAT on staff entertainment')] });
    expect(staff.totalAddBacks).toBe(0);
  });

  it('is added back only when a person says it could have been recovered', () => {
    const v = line('v', 'vat_expensed', 1_000, 'VAT expensed');
    expect(compute({ pbt: 1_000_000, lines: [v], answers: { v: { vatRecoverable: 'yes' } } }).totalAddBacks).toBe(1_000);
    expect(compute({ pbt: 1_000_000, lines: [v], answers: { v: { vatRecoverable: 'no' } } }).totalAddBacks).toBe(0);
  });
});

describe('corporate tax is never counted twice', () => {
  const base = () => applyParsedFiles(emptyWorkspace(), [parseWorkbook(tbWorkbook(), 'trial-balance.xlsx')]);
  const withPbt = (value: number) => {
    const ws = base();
    return evaluate({ ...ws, headline: { ...ws.headline, pbt: { value, byHand: true } } });
  };

  it('a real profit before tax (733,000) has no tax in it: not added back again, and the working says why', () => {
    const ev = withPbt(733_000);
    expect(ev.result.startsAfterTax).toBe(false);
    expect(ev.result.taxableIncome).toBe(743_000);
    expect(ev.result.noEffect.find((l) => l.account === 'Corporate tax expense')?.reason).toContain('Already left out of profit before tax');
  });

  it('a "profit" that is really after tax (673,000) gets the tax added back, with a flag', () => {
    const ev = withPbt(673_000);
    expect(ev.result.startsAfterTax).toBe(true);
    expect(ev.result.taxableIncome).toBe(743_000);
    expect(ev.result.tax).toBe(33_120);
    expect(ev.flags.find((f) => f.key === 'RV-08:above-pbt')?.message).toContain('added back in the working');
    expect(ev.flags.some((f) => f.key === 'DATA:tb-vs-pbt')).toBe(false);
  });

  it('a deferred tax credit in profit is taken out', () => {
    const rows = [...TB_ROWS.slice(0, -1), ['', 'Deferred tax income', null, 20_000], ['', 'Corporate tax expense', 80_000, null]] as Rows;
    const { ev } = run(rows);
    expect(ev.result.addBacks.find((a) => a.account === 'Corporate tax expense')?.amount).toBe(80_000);
    expect(ev.result.deductions.find((d) => d.account === 'Deferred tax income')?.amount).toBe(20_000);
    expect(ev.result.taxableIncome).toBe(743_000);
  });
});

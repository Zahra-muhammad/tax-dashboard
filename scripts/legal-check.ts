/**
 * npm run legal:check
 *
 * Phase 10: goes through section 5A rule by rule. Runs the unit and database
 * tests, then prints (and writes to docs/LEGAL_CHECK.md) a table of
 *   rule | where it lives in the code | which tests prove it | pass/fail
 * Exits with an error if any row fails, a test is missing, or a file listed
 * for a rule doesn't exist.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { formatRuleValue } from "../lib/tax-rules/format";
import { CALCULATOR_ONLY, EARLIER_VERSIONS, type CalculatorRule } from "../tests/legal/calculator-rules";
import { QUALITY } from "../tests/legal/quality";
import { PRINCIPLES, SECTION_5A } from "../tests/legal/section-5a";

const ROOT = path.resolve(__dirname, "..");

interface Assertion {
  ancestorTitles: string[];
  title: string;
  status: string;
}
interface Report {
  numTotalTests: number;
  numPassedTests: number;
  numFailedTests: number;
  testResults: { name: string; assertionResults: Assertion[] }[];
}

function runTests(): Report {
  const dir = mkdtempSync(path.join(tmpdir(), "legal-check-"));
  const out = path.join(dir, "vitest.json");
  console.log("Running the unit, database and calculator tests…");
  const npx = process.platform === "win32" ? "npx.cmd" : "npx";
  spawnSync(npx, ["vitest", "run", "--project", "unit", "--project", "db", "--project", "calculator", "--reporter=json", `--outputFile=${out}`], { cwd: ROOT, stdio: "ignore", shell: process.platform === "win32" });
  if (!existsSync(out)) throw new Error("The tests didn't produce a report. Run `npm test` to see why.");
  const report = JSON.parse(readFileSync(out, "utf8")) as Report;
  rmSync(dir, { recursive: true, force: true });
  return report;
}

interface PwSpec {
  title: string;
  ok: boolean;
  file: string;
}
interface PwSuite {
  title: string;
  specs?: PwSpec[];
  suites?: PwSuite[];
}

/** The last browser run (npm run test:e2e writes test-results/e2e-results.json); null if there is none. */
function loadBrowserRun(): { passed: Map<string, boolean>; when: string; total: number; failed: number } | null {
  const file = path.join(ROOT, "test-results", "e2e-results.json");
  if (!existsSync(file)) return null;
  const run = JSON.parse(readFileSync(file, "utf8")) as { suites: PwSuite[]; stats: { startTime: string; expected: number; unexpected: number; flaky: number; skipped: number } };
  const passed = new Map<string, boolean>();
  const walk = (suite: PwSuite, titles: string[]) => {
    for (const spec of suite.specs ?? []) passed.set(`e2e/${path.basename(spec.file)} :: ${[...titles, spec.title].join(" > ")}`, spec.ok);
    for (const child of suite.suites ?? []) walk(child, [...titles, child.title]);
  };
  for (const top of run.suites) walk(top, []); // a top-level suite is the spec file itself
  const s = run.stats;
  return { passed, when: s.startTime.slice(0, 16).replace("T", " "), total: s.expected + s.unexpected + s.flaky, failed: s.unexpected };
}

const results = new Map<string, string>();
function index(report: Report) {
  for (const file of report.testResults) {
    const rel = path.relative(ROOT, file.name).replace(/\\/g, "/");
    for (const a of file.assertionResults) results.set(`${rel} :: ${[...a.ancestorTitles, a.title].join(" > ")}`, a.status);
  }
}

type Outcome = { ok: boolean; lines: string[] };
function check(tests: string[], code: string[]): Outcome {
  const lines: string[] = [];
  let ok = tests.length > 0;
  for (const t of tests) {
    const status = results.get(t);
    if (status !== "passed") ok = false;
    lines.push(`${status === "passed" ? "✓" : status ? "✗" : "MISSING"} ${t}`);
  }
  for (const f of code) {
    if (!existsSync(path.join(ROOT, f))) {
      ok = false;
      lines.push(`MISSING FILE ${f}`);
    }
  }
  return { ok, lines };
}

const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");
const shortTest = (t: string) => {
  const [file, name] = t.split(" :: ");
  return `\`${path.basename(file ?? "")}\` › ${name ?? ""}`;
};

function main() {
  const report = runTests();
  index(report);
  const rows: string[] = [];
  let pass = 0;
  let fail = 0;
  const failures: string[] = [];

  rows.push("| # | Rule (section 5A) | Stored as | Code | Tests | Result |", "|---|---|---|---|---|---|");
  SECTION_5A.forEach((r, i) => {
    const stored = `tests/legal/section-5a.test.ts :: section 5A rules are stored exactly > ${r.key}`;
    const tests = [stored, ...r.tests];
    const o = check(tests, r.code);
    if (o.ok) pass++;
    else {
      fail++;
      failures.push(`${r.key}\n  ${o.lines.filter((l) => !l.startsWith("✓")).join("\n  ")}`);
    }
    rows.push(
      `| ${i + 1} | **${cell(r.section)}**<br>${cell(r.rule)} | \`${r.key}\`<br>${cell(formatRuleValue(r.value, r.unit))} from ${r.from} | ${r.code.map((c) => `\`${c}\``).join("<br>")} | ${tests.map((t) => cell(shortTest(t))).join("<br>")} | ${o.ok ? "✅ pass" : "❌ FAIL"} |`,
    );
  });

  const principleRows: string[] = ["| # | Area | Rule (section 5A) | Code | Tests | Result |", "|---|---|---|---|---|---|"];
  PRINCIPLES.forEach((p, i) => {
    const o = check(p.tests, p.code);
    if (o.ok) pass++;
    else {
      fail++;
      failures.push(`${p.rule}\n  ${o.lines.filter((l) => !l.startsWith("✓")).join("\n  ")}`);
    }
    principleRows.push(`| ${i + 1} | ${cell(p.area)} | ${cell(p.rule)} | ${p.code.map((c) => `\`${c}\``).join("<br>")} | ${p.tests.map((t) => cell(shortTest(t))).join("<br>")} | ${o.ok ? "✅ pass" : "❌ FAIL"} |`);
  });

  // the calculator's own numbers (not in section 5A) and the earlier versions: stored exactly,
  // not confirmed, with the reference status the tax team must clear before go-live
  const STATUS: Record<CalculatorRule["referenceStatus"], string> = { stated: "stated", check_reference: "**check reference**", source_missing: "**source missing**" };
  const calcRows: string[] = ["| # | Rule | Calculator setting | Value | In force | Legal reference | Reference status | Test | Result |", "|---|---|---|---|---|---|---|---|---|"];
  const calcTest = (r: CalculatorRule, earlier: boolean) =>
    earlier
      ? `tests/legal/section-5a.test.ts :: earlier versions (the user's decisions of 27 and 28 Nov 2026) > ${r.key} from ${r.from} to ${r.to}`
      : `tests/legal/section-5a.test.ts :: the calculator's own numbers (approved 26 Nov 2026, not in section 5A) > ${r.key} (${r.setting})`;
  [...CALCULATOR_ONLY.map((r) => [r, false] as const), ...EARLIER_VERSIONS.map((r) => [r, true] as const)].forEach(([r, earlier], i) => {
    const t = calcTest(r, earlier);
    const o = check([t], []);
    if (o.ok) pass++;
    else {
      fail++;
      failures.push(`${r.key}\n  ${o.lines.join("\n  ")}`);
    }
    calcRows.push(
      `| ${i + 1} | \`${r.key}\`${earlier ? " (earlier version)" : ""} | ${cell(r.setting)} | ${cell(formatRuleValue(r.value, r.unit))} | ${r.from} to ${r.to ?? "today"} | ${cell(r.legalReference || "—")} | ${STATUS[r.referenceStatus]} | ${cell(shortTest(t))} | ${o.ok ? "✅ pass" : "❌ FAIL"} |`,
    );
  });

  // section 9: the strict quality rules
  const browser = loadBrowserRun();
  let notRun = 0;
  const qualityRows: string[] = ["| # | Rule (section 9) | Code | Tests | Result |", "|---|---|---|---|---|"];
  QUALITY.forEach((q, i) => {
    const o = q.tests.length ? check(q.tests, q.code) : { ok: true, lines: [] as string[] };
    let result: string;
    if (!o.ok) {
      fail++;
      failures.push(`${q.rule}\n  ${o.lines.filter((l) => !l.startsWith("✓")).join("\n  ")}`);
      result = "❌ FAIL";
    } else if (q.e2e?.length && !browser) {
      notRun++;
      result = "⏸ needs the browser suite";
    } else if (q.e2e?.length && browser) {
      const bad = q.e2e.filter((t) => browser.passed.get(t) !== true);
      if (bad.length) {
        fail++;
        failures.push(`${q.rule}\n  ${bad.map((t) => `${browser.passed.has(t) ? "✗" : "NOT IN THE LAST BROWSER RUN"} ${t}`).join("\n  ")}`);
        result = "❌ FAIL";
      } else {
        pass++;
        result = "✅ pass";
      }
    } else {
      pass++;
      result = "✅ pass";
    }
    const tests = [...q.tests.map((t) => cell(shortTest(t))), ...(q.e2e ?? []).map((t) => `${cell(shortTest(t))} (browser)`)];
    qualityRows.push(`| ${i + 1} | ${cell(q.rule)} | ${q.code.map((c) => `\`${c}\``).join("<br>")} | ${tests.join("<br>")} | ${result} |`);
  });

  const total = SECTION_5A.length + PRINCIPLES.length + CALCULATOR_ONLY.length + EARLIER_VERSIONS.length + QUALITY.length;
  const md = [
    "# Legal check: section 5A, rule by rule",
    "",
    `Generated by \`npm run legal:check\` on ${new Date().toISOString().slice(0, 10)}. Do not edit by hand.`,
    "",
    `**${pass} of ${total} rows pass.**${notRun ? ` ${notRun} row(s) need the browser suite (run \`npm run test:e2e\`, then this check again).` : ""} Unit, database and calculator tests: ${report.numPassedTests} of ${report.numTotalTests} passed${report.numFailedTests ? `, ${report.numFailedTests} failed` : ""}.${browser ? ` Browser suite (last full run, ${browser.when} UTC): ${browser.total - browser.failed} of ${browser.total} passed.` : ""}`,
    "",
    "Every rule in the `tax_rules` table is checked against a hand-written copy of section 5A (value, unit, start date, legal reference and source link), so a number can't change without this check failing. Rules marked only with the reference data and the Settings page are stored and shown (with their Source link) but not used in a calculation yet; the brief asks only that they be stored, or (Pillar Two) explicitly says to build nothing.",
    "",
    "All rules start as **Not yet confirmed by the tax team** until the Head of department confirms them in Settings → Tax rules.",
    "",
    "## Rules in the tax_rules table",
    "",
    ...rows,
    "",
    "## How rules, dates, invoices and personal data are handled",
    "",
    ...principleRows,
    "",
    "## Section 9: strict quality rules",
    "",
    "The brief's quality rules (no bugs in tax logic), each with the tests that prove it. Rows marked (browser) are checked against the last browser run.",
    "",
    ...qualityRows,
    "",
    "## The calculator's own numbers and the earlier versions (not in section 5A)",
    "",
    `The ${CALCULATOR_ONLY.length} numbers only the calculator used, stored with the calculator's values unchanged (the user's decisions of 26 Nov 2026), and the ${EARLIER_VERSIONS.length} earlier rule versions added on 27 and 28 Nov 2026. References and status as of the tax team's answers (8 Dec 2026). None is confirmed yet: the Head of department confirms each rule in the app. Every **check reference** and **source missing** row must be cleared by the tax team before real clients go in (see GO_LIVE_CHECKLIST.md).`,
    "",
    ...calcRows,
    "",
  ].join("\n");
  writeFileSync(path.join(ROOT, "docs", "LEGAL_CHECK.md"), md);

  console.log("");
  console.table(SECTION_5A.map((r) => ({ rule: r.key, value: formatRuleValue(r.value, r.unit), file: r.code[0] ?? "", tests: r.tests.length + 1, result: check([`tests/legal/section-5a.test.ts :: section 5A rules are stored exactly > ${r.key}`, ...r.tests], r.code).ok ? "pass" : "FAIL" })));
  console.log(`\n${pass} of ${total} rows pass.${notRun ? ` ${notRun} need the browser suite.` : ""} Tests: ${report.numPassedTests}/${report.numTotalTests} passed.${browser ? ` Browser: ${browser.total - browser.failed}/${browser.total} (${browser.when} UTC).` : ""} Written to docs/LEGAL_CHECK.md`);
  if (fail) {
    console.error(`\n${fail} row(s) FAILED:\n${failures.join("\n")}`);
    process.exit(1);
  }
}

main();

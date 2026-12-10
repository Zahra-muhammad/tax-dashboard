/**
 * Section 9 of the brief ("Strict quality rules"), rule by rule, for `npm run legal:check`:
 * where each rule lives and which tests prove it. `tests` are unit / database / calculator
 * tests (run by the check itself); `e2e` are browser tests, checked against the last full
 * browser run's results (test-results/e2e-results.json, written by `npm run test:e2e`).
 */
export interface QualityRule {
  rule: string;
  code: string[];
  tests: string[];
  e2e?: string[];
}

const Q = "tests/legal/quality.test.ts :: section 9: the code";
const ct = (name: string) => `lib/tax-rules/ct.test.ts :: ${name}`;
const dates = (name: string) => `lib/tax-rules/dates.test.ts :: ${name}`;
const rls = (name: string) => `tests/db/rls.test.ts :: ${name}`;
const jobs = (name: string) => `tests/db/jobs.test.ts :: repeating work: run the daily job for a fake date > ${name}`;
const sweep = (name: string) => `tests/db/security-sweep.test.ts :: ${name}`;
const security = (name: string) => `lib/auth/security.test.ts :: ${name}`;

export const QUALITY: QualityRule[] = [
  { rule: "TypeScript strict mode everywhere, no `any`", code: ["tsconfig.json", "scripts/typecheck.mjs"], tests: [`${Q} > TypeScript strict mode is on, and the app code never uses \`any\``] },
  {
    rule: "Validate every form and API input with Zod on the server",
    code: ["app/(app)/payments/actions.ts", "app/(app)/clients/actions.ts", "app/api/invoices/[id]/pdf/route.tsx"],
    tests: [`${Q} > every server action checks its input with Zod on the server`, `${Q} > every API address with an id in it checks the id is a real one (Zod) before using it`],
  },
  {
    rule: "Money in whole fils, never floating point; rounded once, half-up, to the fils",
    code: ["lib/money.ts", "supabase/migrations/20261121000400_money.sql"],
    tests: [
      `${Q} > money is whole fils: no floating-point maths in the money code`,
      "lib/money.test.ts :: vatHalfUp > rounds half up to the fils",
      "lib/money.test.ts :: vatHalfUp > is worked out once on the total, not per line",
      rls("Documents and money > rejects a document whose VAT is not 5% rounded half-up on the total"),
    ],
  },
  { rule: "All tax logic is pure functions in lib/tax-rules (no database calls), tested alone", code: ["lib/tax-rules/"], tests: [`${Q} > tax logic is pure: lib/tax-rules reads nothing from the database or the network`] },
  { rule: "Edge case: leap years", code: ["lib/tax-rules/dates.ts"], tests: [dates("addMonths (end-of-month aware) > 3 months after 30 November = 28 February, or 29 in a leap year")] },
  { rule: "Edge case: the 31st of the month", code: ["lib/tax-rules/dates.ts"], tests: [dates("addMonths (end-of-month aware) > 9 months after 31 March = 31 December")] },
  { rule: "Edge case: a holiday right before a deadline", code: ["lib/tax-rules/dates.ts"], tests: [dates("business days > skips public holidays, including ones right before the deadline")] },
  { rule: "Edge case: a deadline on a weekend", code: ["lib/tax-rules/deadlines.ts"], tests: ["lib/tax-rules/deadlines.test.ts :: computeLegalDeadline > flags a legal date on a weekend without moving it (default)"] },
  {
    rule: "Edge case: a period that straddles 14 April 2026 (old vs new penalties)",
    code: ["lib/tax-rules/rules.ts", "lib/tax-rules/penalties.ts"],
    tests: [
      "lib/tax-rules/rules.test.ts :: ruleInForce > uses the version in force on the date, not the latest one (period straddling 14 April 2026)",
      "lib/tax-rules/timeline.test.ts :: penaltyAtRisk > uses the rule in force on the deadline date: before 14 April 2026 the new penalties don't apply",
    ],
  },
  { rule: "Edge case: SBR for a period ending 31 Dec 2029 (allowed) vs 31 Dec 2030 (not allowed)", code: ["lib/tax-rules/ct.ts"], tests: [ct("Small Business Relief > a period ending 31 Dec 2029 is allowed; one ending 31 Dec 2030 is not")] },
  { rule: "Edge case: revenue exactly AED 3,000,000 (allowed) vs AED 3,000,001 (not allowed)", code: ["lib/tax-rules/ct.ts"], tests: [ct("Small Business Relief > revenue AED 3,000,000 allowed vs AED 3,000,001 not allowed")] },
  { rule: "Edge case: taxable income exactly AED 375,000 (tax 0)", code: ["lib/tax-rules/ct.ts"], tests: [ct("CT rate: 0% up to AED 375,000, 9% above > taxable income exactly AED 375,000 → tax 0; one fils more → 9% of that fils, rounded")] },
  { rule: "Edge case: losses exactly at the 75% cap", code: ["lib/tax-rules/ct.ts"], tests: [ct("tax losses: up to 75% of taxable income > losses exactly at the 75% cap are used in full")] },
  {
    rule: "End-to-end tests for the main flows: log in per role, add client, create task, move stages, proposal to accepted, invoice to paid, CT calculator with reviewer sign-off",
    code: ["e2e/"],
    tests: [],
    e2e: [
      "e2e/auth.spec.ts :: Admin sees everything, including Settings and the Outbox",
      "e2e/auth.spec.ts :: Head of department gets Team and the tax rules, not the Admin settings",
      "e2e/auth.spec.ts :: Staff can't open Settings or Team",
      "e2e/clients.spec.ts :: add a client with Emirates ID, passport, MOA and AOA",
      "e2e/tasks.spec.ts :: create a task: checklist copied, deadline from the rule; Pillar Two can't be chosen",
      "e2e/tasks.spec.ts :: move stages: forward by clicking, backwards needs a reason",
      "e2e/proposals.spec.ts :: CT return + 4 VAT returns from the bundle: 11,000 + VAT 550 = 11,550; edit a sentence, A4 PDF, send, accept → tasks, repeats, invoices; renew",
      "e2e/money.spec.ts :: a proposal goes to accepted, then the advance invoice is raised and paid",
      "e2e/calculator.spec.ts :: a CT return: from the client record, reasons, versions, sent back, approved by the reviewer, figures on the task, then Filed",
    ],
  },
  {
    rule: "Database safety: anything that changes several tables happens in one transaction (accepting a proposal, raising an invoice, importing clients)",
    code: ["supabase/migrations/20261127000400_accept_creates_due_tasks.sql", "supabase/migrations/20261121001300_payments_phase7.sql"],
    tests: [
      "tests/db/proposals.test.ts :: accepting a proposal > creates the tasks, the repeats and the invoice records, in one go",
      "tests/db/payments.test.ts :: every invoice is a complete UAE tax invoice, kept exactly as issued > can't be issued until FinApt's address and VAT TRN are in Settings, and a refused attempt uses no number",
      "tests/db/clients.test.ts :: Excel import > imports many clients in one transaction, and imports none if one is a duplicate",
    ],
  },
  {
    rule: "Database safety: unique constraints (TRN, invoice number, proposal number) and check constraints (amounts ≥ 0, valid statuses)",
    code: ["supabase/migrations/20261121000200_clients.sql", "supabase/migrations/20261121000400_money.sql", "supabase/migrations/20261121000100_foundation.sql"],
    tests: [
      "tests/db/clients.test.ts :: adding a client > refuses a second client with the same TRN or licence number",
      rls("Documents and money > takes each proposal and invoice number in one locked step, so two at once can't share one, and a cancelled attempt gives it back"),
      rls("Documents and money > won't accept payments above what is still due"),
      rls("Everyone, including Admin: rules nobody can break > a task's stage must belong to its tracker"),
    ],
  },
  {
    rule: "Daily jobs are idempotent (twice on the same day creates no duplicate tasks, reminders or emails) and each job logs a run record",
    code: ["lib/jobs/daily.ts", "supabase/migrations/20261121000100_foundation.sql"],
    tests: [jobs("running it twice the same day creates nothing new"), jobs("even if the run log is cleared, the database keys stop duplicates"), jobs("logs every run"), "tests/db/jobs.test.ts :: reminders: a client missing documents > another on day 7, and running twice sends nothing more"],
  },
  {
    rule: "RLS tests: every forbidden action as Staff is refused",
    code: ["tests/db/rls.test.ts", "tests/db/security-sweep.test.ts", "tests/rls/live.test.ts"],
    tests: [
      rls("Staff: forbidden actions are refused > can read settings but can't change them, directly or through the function"),
      rls("Staff: forbidden actions are refused > can't delete anything"),
      rls("Staff: forbidden actions are refused > works on their own task but can't touch or reassign other people's work"),
      rls("Staff: forbidden actions are refused > can't approve proposals"),
      sweep("the Admin-only tables (Settings) > Staff and the Head of department change nothing in them, whatever row they try"),
      sweep("every table > has Row Level Security switched on"),
    ],
  },
  {
    rule: "Issued invoices, filed returns, approved calculations and the audit log are read-only; corrections create new records",
    code: ["supabase/migrations/20261121000400_money.sql", "supabase/migrations/20261127000700_tax_invoice_details.sql", "supabase/migrations/20261127000100_calculator_port.sql"],
    tests: [
      rls("Documents and money > gives an invoice its number only when it is issued, then makes it read-only"),
      "tests/db/tasks.test.ts :: creating tasks > a filed return is read-only",
      "tests/db/calculators.test.ts :: review > an approved calculation is read-only, even for the database owner",
      "tests/db/calculators.test.ts :: review > a change after approval is a new version: the approval is superseded and Filed is blocked again",
      rls("Everyone, including Admin: rules nobody can break > the audit log is read-only even for the database owner"),
    ],
  },
  { rule: "CI: a GitHub Actions workflow runs type-check, lint, unit tests and end-to-end tests on every push", code: [".github/workflows/ci.yml"], tests: [`${Q} > CI runs the type-check, lint, unit and database tests, the build and the end-to-end tests on every push`] },
  {
    rule: "Errors: never a blank screen; errors are logged (Sentry) and a plain message is shown",
    code: ["app/(app)/error.tsx", "app/error.tsx", "lib/log-error.ts", "lib/data/must.ts"],
    tests: [`${Q} > never a blank screen: every part of the app has an error page, and errors are logged (Sentry when set)`, "tests/unit/log-error.test.ts :: Sentry DSN > is turned into the envelope URL and key", "tests/unit/log-error.test.ts :: friendly error messages > hides technical messages from Postgres"],
  },
  { rule: "Security: rate-limit login", code: ["lib/auth/login-limit.ts", "lib/auth/rate-limit.ts", "app/login/actions.ts"], tests: [security("login rate limit > blocks an email address after 5 failed logins in the window (the setting), not before"), security("login rate limit > blocks a network address that fails 4 times as often (someone trying many accounts)")] },
  // the brief says "require strong passwords"; the user chose (10 Dec 2026) at least 8 characters, no character rules
  { rule: "Security: passwords of at least 8 characters (no character rules, the user's choice)", code: ["lib/auth/password-policy.ts"], tests: ["lib/auth/password-policy.test.ts :: password policy > refuses a password shorter than 8 characters", "tests/unit/create-admin.test.ts :: npm run create-admin: checking the answers > refuses a weak password (the same policy as the login screen)"] },
  {
    rule: "Security: log staff out after 8 hours idle",
    code: ["lib/auth/idle.ts", "lib/supabase/proxy.ts"],
    tests: [security("log staff out after 8 hours idle > keeps someone active within 8 hours, logs them out after"), security("log staff out after 8 hours idle > counts no record of activity as idle (the cookie expired or was removed), never as active")],
  },
  { rule: "Security: offer two-factor login for Admin and Head", code: ["lib/auth/permissions.ts", "app/(app)/account/actions.ts", "lib/supabase/proxy.ts"], tests: ["lib/auth/permissions.test.ts :: two-step login > is offered to the Admin and the Head of department, not Staff"] },
];

# Go-live checklist: before real clients go in

Everything that must happen before the FinApt Tax admin panel holds real client data. Until every box below is ticked, use only the **test project** (`finapt-tax-test`) with its fake demo data.

Each item says who does it. When an item needs a decision, the decision comes first and the setup follows.

- [Tax team](#1-tax-team): confirm the rules the app follows.
- [Management](#2-management): approve where the data lives, pay for the plans, give the real details.
- [Technical](#3-technical): set up the live project and switch things on.
- [Final check](#4-final-check-on-the-day): the last steps on the day.

---

## 1. Tax team

The app shows **"Not yet confirmed by the tax team"** next to every figure or deadline that comes from an unconfirmed rule. On the first day, that is every rule.

### 1.1 Confirm every rule (Head of department)

- [x] The tax team filled in `docs/review/Tax_Rules_For_Review.xlsx` and returned it on 8 Dec 2026 (`Tax_Rules_For_Review (2).xlsx`). Their answers are loaded by migration `20261208000200_tax_rules_references_from_tax_team.sql`: law references only, no figure or date changed (see 1.2 and 1.3b). The review files stay on the computer, out of Git.
- [ ] **Confirm the 68 rules the tax team answered "Yes"** in Settings → Tax rules. The list, in the same order as the screen, is `docs/review/Rules_To_Confirm.xlsx`. The import did not confirm them: only the Head of department confirms, and the app records who and when.
- [ ] Go through **Settings → Tax rules** and confirm every rule, one by one: the section 5A rules, the 16 calculator numbers and the 14 earlier versions, 113 rule versions in use (100 rules; 9 VAT rules have a version from before 2026, the VAT late registration penalty has 3 versions, and the 2 VAT late deregistration penalties have 2 each). Only the Head of department can confirm. If a value is wrong, the Admin adds a new version; old versions are never overwritten.
- [ ] Use [docs/LEGAL_CHECK.md](docs/LEGAL_CHECK.md) as the worksheet: it lists every rule, where it is used, and the tests that prove it.
- [ ] Check each rule's **start date**. They were set per law section: CT 1 Jun 2023, CT registration 1 Mar 2024, VAT and tax procedures 1 Jan 2026, administrative penalties 14 Apr 2026, e-invoicing 1 May 2026, Pillar Two 1 Jan 2025. In particular, say which tax-procedure rules came in with Cabinet Decision No. 17 of 2026 (1 Apr 2026).
- [ ] Add **article numbers and direct source links**. Every rule's Source link opens the FTA legislation page for now.

### 1.2 The 16 calculator numbers: answered by the tax team (8 Dec 2026)

These numbers came from the existing calculator, not from section 5A. Their values are the calculator's, unchanged, and the tax team agreed with all 16 figures. 13 references were right ("Yes"), 3 were corrected, and the waiver period now has one. Only the audit threshold is still "check reference". Then the Head confirms each rule.

| # | Rule | Number | Reference (8 Dec 2026) | Status |
|---|---|---|---|---|
| 1 | Tax losses usable from periods starting on or after | 1 Jun 2023 | FDL 47/2022, Chapter Eleven, Art. 37 (corrected from Art. 69/70) | stated |
| 2 | Losses: ownership continuity | 50% | FDL 47/2022, Art. 39 | stated |
| 3 | Connected persons: disclosure above | AED 500,000 | FDL 47/2022, Art. 36; MD 97/2023; FTA CT Returns Guide (Nov 2024) | stated |
| 4 | Related-party schedule: total above | AED 40,000,000 | FTA CT Returns Guide (Nov 2024) | stated |
| 5 | Related-party schedule: each category above | AED 4,000,000 | FTA CT Returns Guide (Nov 2024) | stated |
| 6 | Audited accounts: revenue above | AED 50,000,000 | MD 82/2023; MD 84/2025 (from 25 March 2025). The tax team said MD 84/2025; the rule starts 1 Jun 2023, so both are cited (the user's decision) | **check reference** |
| 7 | Participation exemption: minimum ownership | 5% | FDL 47/2022, Art. 23 | stated |
| 8 | Participation exemption: minimum acquisition cost | AED 4,000,000 | FDL 47/2022, Art. 23; MD 302/2024 (corrected from MD 116/2023) | stated |
| 9 | Participation exemption: minimum holding | 12 months | FDL 47/2022, Art. 23 | stated |
| 10 | Participation exemption: minimum tax rate of the investee | 9% | FDL 47/2022, Art. 23 | stated |
| 11 | Participation exemption: maximum non-qualifying assets | 50% | FDL 47/2022, Art. 23 | stated |
| 12 | Participation exemption: restructuring block | 2 years | FDL 47/2022, Art. 23 | stated |
| 13 | QFZP: periods of normal rates after failing the conditions | 5 | FDL 47/2022, Art. 18 | stated |
| 14 | Late-registration penalty waiver | 7 months | FTA Public Clarification CTP006 (supplied by the tax team) | stated |
| 15 | Late CT filing per month, months 1–12 (up to 13 Apr 2026) | AED 500 | Cabinet Decision 75/2023 as amended | stated |
| 16 | Late CT filing per month, from month 13 (up to 13 Apr 2026) | AED 1,000 | Cabinet Decision 75/2023 as amended | stated |

### 1.3 Earlier rule versions and missing ones

- [ ] Confirm the two earlier versions added on 27 Nov 2026: **VAT 5%** from 1 Jan 2018 to 31 Dec 2025 (FDL 8/2017, Art. 3) and **CT late payment 14% a year** from 1 Jun 2023 to 13 Apr 2026 (Cabinet Decision 75/2023).
- [ ] **VAT late-payment penalty before 14 Apr 2026:** not in the app, because no figures were given. For earlier dates the app shows "no rule". Supply the figures and reference if they are needed.
- [ ] Confirm the earlier VAT versions added on 28 Nov 2026, from **1 Jan 2018 to 31 Dec 2025** (FDL 8/2017), with the same figures as today: the AED 375,000 mandatory threshold, the 12-month look-back and 30-day look-ahead, 30 days to apply, the AED 187,500 voluntary threshold, the 28-day return deadline, 20 business days to deregister, and the 14-day tax invoice. The 5-year excess input tax limit and the reverse-charge self-invoicing change have no earlier version (new from 2026).
- [ ] **VAT late registration penalty before 14 Apr 2026** (added 28 Nov 2026, "check reference"): **AED 20,000** from 1 Jan 2018 to 27 Jun 2021 (Cabinet Decision 40/2017) and **AED 10,000** from 28 Jun 2021 to 13 Apr 2026 (Cabinet Decision 49/2021). The figures come from EY and PwC tax alerts, not from the decision's own text: check them. The AED 10,000 version that started on 1 Jan 2026 is archived (kept, not deleted); the same figure applies again from 14 Apr 2026, citing Cabinet Decision 129/2025.
- [ ] **VAT late deregistration penalties** (AED 1,000 for each month late, capped at AED 10,000): from 14 Apr 2026 they cite Cabinet Decision 129/2025. The earlier version, with the same figures, runs from 28 Jun 2021 to 13 Apr 2026 and cites Cabinet Decision 49/2021 (amending CD 40/2017), marked "check reference". Nothing is loaded before 28 Jun 2021 (no figure was given). Their 1 Jan 2026 versions are archived, not deleted.
- [ ] **Other penalties before 14 Apr 2026:** same as the late-payment penalty above, not in the app.
- [x] **The tax team marked the older VAT versions as "repeated" (8 Dec 2026).** They are kept (the user's decision): each covers different dates, and without them the app has no VAT rule for anything before 2026 (for example, a 2025 VAT return's deadline). The same goes for the monthly late deregistration penalty and its cap: two numbers the app needs. Future review files show older versions on their own sheet, and the monthly penalty with its cap in one row.

### 1.3a References named on 28 Nov 2026 ("check reference")

- [x] **CT late registration penalty:** Cabinet Decision No. 10 of 2024. The tax team answered "Yes" (now stated).
- [ ] **All 8 Pillar Two rules:** Federal Decree-Law No. 60 of 2023; Cabinet Decision No. 142 of 2024. The 3 rows that also cited FTA Decision No. 12 of 2026 (the EUR 750 million test, the 7-month registration, the 30 Nov 2026 transitional deadline) keep it. **Not answered by the tax team yet.**
- [ ] **Audit threshold (AED 50,000,000):** now cites both decisions (row 6 in 1.2). Ask the tax team to check this wording.

### 1.3b References corrected by the tax team (8 Dec 2026), and what is still open

Loaded as they wrote them:

- **CT deregistration within 3 months:** FTA Decision No. 6 of 2023 (issued 7 April 2023, effective 1 June 2023).
- **VAT return by the 28th day** (from 1 Jan 2026): Article 64, Cabinet Decision No. 52 of 2017 (the VAT Executive Regulation), as amended.
- **VAT deregistration within 20 business days** (the version from 1 Jan 2018 to 31 Dec 2025, where they wrote it): Article 21 of FDL 8/2017 as amended, with Article 14(1) of Cabinet Decision No. 52 of 2017.
- **VAT late deregistration penalties from 14 Apr 2026:** Cabinet Decision No. 40 of 2017, as amended by Cabinet Decision No. 129 of 2025, Table 1, Item 4. (They wrote it on the 2021 to 2026 version; CD 129/2025 applies from 14 Apr 2026, so it went on the versions from that date. The 2021 to 2026 versions keep CD 49/2021.)
- **Transfer pricing master file and local file (3 rules):** Ministerial Decision No. 97 of 2023, under Article 55 of FDL 47/2022.
- **E-invoicing (7 rules):** Article 5(1)(a), (b) or (c) of Ministerial Decision No. 244 of 2025 (Phase 1 "as amended by MD 66/2026"). Each rule's name now says its phase (Phase 1, 2 or 3).

Still to ask the tax team:

- [ ] **VAT late registration penalty from 14 Apr 2026:** they wrote "Cabinet Decision No. 40 of 2017, as amended by Cabinet Decision No. 129 of 2025, Table No." with no number. Which table and item? Loaded without it, still "check reference".
- [ ] **Rows with no Yes / No:** 18 VAT rows (most are the older versions they marked as repeated; also today's versions of the AED 375,000 threshold, the look-back, look-ahead and 30 days to apply, the 20 business days to deregister, the late deregistration penalty and cap, and the 5-year excess input tax limit), the 3 transfer pricing and 7 e-invoicing rules (references given, figures not answered), and the 8 Pillar Two rules.

### 1.4 Holidays and deadlines

- [ ] Give the Admin the **official UAE public holidays** for 2026 and 2027. Islamic holidays move with the moon sighting, so confirm those dates when they are announced. From 1 December the dashboard warns the Admin if next year's holidays are missing. Business-day deadlines (VAT deregistration, reconsideration) are only right when the holidays are loaded.
- [ ] Decide **"shift a deadline that falls on a weekend or holiday"** (setting `shift_deadline_on_holiday`). Today it is off: the app shows the legal date with "falls on a non-working day" and doesn't move it.

### 1.5 Services, checklists and wording

- [x] **Tax team's answers loaded (8 Dec 2026)** from [docs/review/Services_For_Review (1).xlsx](docs/review/Services_For_Review%20(1).xlsx), by migration `20261208000100_services_scope_from_tax_team.sql`:
  - the scope of work (proposal wording) for 24 services, as the tax team wrote it;
  - TP-3.1 renamed "TP Benchmarking Report";
  - CT-1.1 "Details of Authorized Signatory, e.g. email, contact number, Emirates ID & Passport";
  - CT-1.2 "Proof of business cessation (Signed Board resolution)", and the same document added to VAT-2.2;
  - E-invoicing's first checklist (12 items). Their "FTA portal login details" is asked as the **portal account email only**: login details are shared outside the app.
- [ ] **P2-4.3 (UAE DMTT Registration / Deregistration): ask the tax team.** They split it in two, but the lists look swapped: the "Deregistration" list mentions entities to be registered and the EUR 750 million revenue test, and the "Registration" one keeps "Supporting documents for deregistration". Which list is which, and should Deregistration be its own service? It is unchanged until they answer.
- [ ] **Fees:** the tax team gave 2 of 25. Get the rest; the Admin enters every fee in Settings → Services (no fee is set by the app).
- [ ] Review the **checklists** (227 items: 214 from the services document, 13 from the tax team) and the 24 scopes in Settings → Services.
- [ ] Supply each service's **assumptions and exclusions** (still empty on purpose, because nothing was invented); the Admin enters them in Settings → Services.
- [ ] Review the **email templates** (Settings → Email templates): document requests, reminders, drafts for approval, proposals, invoices.
- [ ] Confirm the assumptions made while building:
  - a retainer bills one unit of each line per period;
  - "on submission" invoices become ready when a task reaches Filed, Submitted, Updated on EmaraTax, Delivered or Advice sent;
  - adjusted EBITDA for the interest cap = taxable income so far + net interest + depreciation;
  - the VAT 201 box mapping;
  - a TRN is 15 digits;
  - invoice numbers look like FA-INV-YYYY-NNNN.
- [ ] Before importing the existing Excel tracker, say how to read its labels "SRR" / "SRR (Tax Liab)", "NP", "RETAINERS" and "CTG REGISTRATION". Also confirm that old invoices and payments come in as notes, not as tax invoices, so invoice numbering stays without gaps.

---

## 2. Management

### 2.1 Decisions

- [ ] **Hosting region.** Approve where client data (Emirates IDs, passports, financial data) may be stored. This decides the live Supabase project's region. It is required by the UAE Personal Data Protection Law (Federal Decree-Law No. 45 of 2021), and **no real client data goes in before it.**
- [ ] **Who handles data requests:** a client asking for their data gets it from the Admin (client page → export). Name the person responsible.
- [ ] **Claude in the assistant (outside AI):** decide yes or no. With it, the chat and what Claude looks up go to Anthropic: client names, their tasks, deadlines and checklists, and colleagues' names (never files, contact details, TRNs, ID numbers or money). Anthropic normally deletes it within 30 days. Without a key nothing is sent and the assistant still works with set commands (README section 6).
- [ ] **Retention:** confirm the policy. The app never deletes anything; tax records are kept at least 7 years for CT, and longer while a refund or audit is open.

### 2.2 Paid plans and accounts

- [ ] **Supabase Pro** for the live project, plus the **point-in-time recovery (PITR)** add-on for backups. Until there is money for it, the free way is `npm run backup` every working day (README "Backups and restore").
- [ ] **Vercel Pro** (optional, recommended for a business): the free Hobby plan is for personal use. Emails go out straight away on either plan; Pro adds the optional 15-minute backup run.
- [ ] **Resend** (email sending) with FinApt's sending domain verified.
- [ ] Optional: **Sentry** for error alerts.

### 2.3 Real details and figures (the Admin enters them in Settings → General)

- [ ] FinApt's legal **name, address and VAT TRN**. They are printed on every tax invoice, and **no invoice can be raised until the address and TRN are set**.
- [ ] Company email and phone; the email **sender name** and **reply-to address** that clients see.
- [ ] **Invoice payment terms** (days) and **proposal validity** (days). Raising an invoice is refused until the payment terms are set.
- [ ] The **minimum fee before Head approval**: the Head of department decides the figure, and an Admin enters it. Until it is set, no proposal needs approval.
- [ ] The **list of staff**: names, work emails, and who is Admin, Head of department or Staff.

---

## 3. Technical

### 3.1 The live Supabase project

- [ ] Create a **new** Supabase project in the approved region (README section 1.3). Never reuse the test project.
- [ ] Link it and apply every migration: `npx supabase link`, then `npm run db:push`.
- [ ] Keep the live keys in `.env.live.local`, never in `.env.local` (that one stays on the test project). In PowerShell, point a script at the live keys first: `$env:FINAPT_ENV_FILE = ".env.live.local"`, and afterwards `Remove-Item Env:FINAPT_ENV_FILE`.
- [ ] **Mark it live:** with `FINAPT_ENV_FILE` set as above, `npm run project:mark-live` (type the project ref when asked). From then on, the seed, `seed:reset`, the test cleanup, the browser tests and the live security tests all refuse to run on it. `npm run project:check` then says "marked LIVE".
- [ ] **Bring in the clients:** after the staff logins exist, Clients → Import from Excel (template on that page). Check the preview, import, then compare the number of clients with the Excel file.
- [ ] **Turn on PITR backups**, and do one practice restore into a scratch project (README "Backups and restore").
- [ ] Check the documents bucket is **private** (the migrations create it that way).

### 3.2 Logins

- [ ] **Never run `npm run seed` on the live project.** The demo logins (`*.demo.finapt.test`) exist only on the test project and must never exist on live. In Settings → Users on live, check that only real staff are listed.
- [ ] Create the **first real Admin** on live with `npm run create-admin`, with `FINAPT_ENV_FILE` pointing at `.env.live.local`. Type the answers when asked; never put a password on the command line. The Admin then adds the other staff in Settings → Users.
- [ ] The Admin and the Head of department turn on **two-step login** (Account page).
- [ ] Supabase Auth settings on live:
  - turn **off** public sign-ups (staff only);
  - set the site URL and redirect URLs to the live address;
  - use the password-reset email template from the README (the `token_hash` link);
  - enable TOTP two-factor.

### 3.3 Environment variables (Vercel, live)

- [ ] `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`: the live project's.
- [ ] `SUPABASE_SERVICE_ROLE_KEY`: **server-side only** (never a `NEXT_PUBLIC_` variable, never in Git, never in a message). The app uses it only for Settings → Users, the cron jobs and the login limiter.
- [ ] `JOBS_DB_URL`: first switch on the limited `finapt_jobs` role with its own long password (README section 5). The daily job never uses the owner's password.
- [ ] `CRON_SECRET`, `APP_URL` (the live address), optional `SENTRY_DSN`.
- [ ] `ASSISTANT_API_KEY`: only if management said yes to Claude (2.1). Server-side only.
- [ ] **Not** `DEMO_PASSWORD` (demo only).
- [ ] After the build, run `npm run test:bundle`: no secret may reach the files the browser downloads.

### 3.4 Emails (EMAIL_LIVE and Resend)

- [ ] Start with `EMAIL_LIVE=false`. Nothing is sent, and the app says so.
- [ ] Put `RESEND_API_KEY` and `EMAIL_FROM` in the environment, with the domain verified in Resend.
- [ ] Send a first real email to an internal FinApt address and check the sender, the reply-to address and the PDF attachment.
- [ ] Then set `EMAIL_LIVE=true`. Emails written while it was off stay **held** and are never sent later by surprise. An email whose attachment can't be read is marked failed, never sent without it.
- [ ] Check the Vercel cron is running: the daily job at 06:00 Dubai (`/api/cron/daily`), which also sends any queued emails. Settings → Daily jobs shows each run. (On the Pro plan only: optionally add `/api/cron/send-emails` every 15 minutes as a backup, see README section 4.)

### 3.5 Live data

- [ ] The Admin loads the **public holidays** (Settings → Holidays) and enters the **service fees and wording** (Settings → Services).
- [ ] Import the real clients (Clients → Import) **only after the region is approved**, and check the duplicate report first.

### 3.6 Code and checks

- [ ] Push the code to GitHub. There is no remote yet, so CI has never run. Make sure CI is green: type-check, lint, unit, database, live security and browser tests.
- [ ] On the **test project**, run everything one last time and keep the results:
  - `npm test`;
  - `npm run test:rls`;
  - the full browser suite (`npm run test:e2e`);
  - `npm run legal:check`, where every row must pass.
- [ ] Never run the browser tests against live: the payment test raises a real tax invoice number.

---

## 4. Final check on the day

- [ ] With `FINAPT_ENV_FILE` pointing at `.env.live.local`, `npm run project:check` says **marked LIVE**; without it, it says **marked TEST** (the test project).
- [ ] Settings → Users on live: only real staff, and Admin and Head have two-step login on.
- [ ] Settings → General: FinApt's address and TRN, payment terms, validity, sender name and reply-to are set.
- [ ] Settings → Tax rules: every rule confirmed by the Head of department, and no "check reference" or "source missing" left.
- [ ] This year's and next year's public holidays are loaded.
- [ ] Backups: PITR is on, or `npm run backup` is done every working day with a second copy off the computer. A practice restore has been done.
- [ ] `EMAIL_LIVE` is set as intended, and a test email has arrived.

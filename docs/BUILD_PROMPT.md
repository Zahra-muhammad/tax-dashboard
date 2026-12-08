# Build the FinApt Tax admin panel (with the CT & VAT calculator)

You are building the internal admin panel for the Tax Department of FinApt Group, an accounting and audit firm in Dubai, UAE. Today the department runs everything in Excel. This app replaces that: one place for clients, tasks, deadlines, proposals, payments and the team.

**Who uses it:** only FinApt staff (Admin, Head of department, Staff). **Clients never log in.** Clients only receive emails. Nothing in this app is public.

Work through the phases below in order. At the end of each phase, stop, run the tests listed for that phase, show me the results, and wait for me to say "next" before starting the next phase.

This project also brings in the **UAE CT & VAT calculator** we already built and tested (in the `calculator/` folder). It becomes the "Calculators" part of this app (section 6 and Phase 8). Do not rewrite its tax engine: move it in and connect it.

---

## 0. Before you write any code

**This project already exists and is the base. Do not start over.** Some phases are already built (for example the app shell, login, clients, documents). The folder now also contains:

```
finapt-tax/
  docs/
    FinApt_Plan.pdf              ← the plan this prompt is based on
    Tax_Services_Details.docx    ← the 25 services with required documents and client information
    Client_Record.xlsx           ← the team's current Excel tracker (DEMO data, not real clients)
    design/FinApt_Dashboard_Plan.png ← the approved dashboard design. Match it.
  calculator/                    ← the finished UAE CT & VAT calculator (Vite + React). Source only, for porting in Phase 8.
```

1. Look at everything already built. Run all tests (unit and end-to-end), `npm run build` and `npm audit`. Then give me a table: **phase | done / partly done / missing | what is left**, checking each phase against this prompt line by line (pages, fields, rules, tests). Reuse what works. Do not delete existing data, tables or migrations without asking me.
2. Read `docs/FinApt_Plan.pdf`, `docs/Tax_Services_Details.docx` (seed the document checklists from it, if not done yet) and `docs/Client_Record.xlsx` (sheets: CTR TY 24/25, Amendments 2026, Deregistration, CT Registration, Complaints & Reconsiderations). Use its columns to shape the import in Phase 2.
3. Read `calculator/README.md`, `calculator/CLAUDE.md` and `calculator/FIXES-2026-11-23.md`, and run its tests (`cd calculator && npm install && npm test`). Note how many pass (it should be 360). That number must stay the same after you move it into the app in Phase 8. Do not move it before Phase 8.
4. Check every rule in section 5A against what is in the code and database now, and list any differences.
5. Show me the table and the test results, then continue with the first phase that is not finished. Ask me any question you really need answered.

## 1. Tech stack

- **Next.js** (App Router, keep the version already in this project) + **React** + **TypeScript** + **Tailwind CSS**. It must be a version with the December 2025 React Server Components security fix (Next.js 15.5.7+ / 16.0.7+). Keep `npm audit` at 0 vulnerabilities.
- **SheetJS 0.20.3 from the SheetJS CDN** (`https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`), never `xlsx` 0.18.5 from npm (it has known security issues). The calculator uses the same version.
- **pdfjs-dist 4.10.38** for reading PDFs (the calculator reads auditor reports and director confirmations)
- **Supabase**: Postgres database, Auth (email + password, staff only), Storage (client documents), Row Level Security on every table. Use `@supabase/ssr` for the login session (cookies + middleware). For local development use the Supabase CLI (`npx supabase start`, needs Docker Desktop) or a free cloud project.
- **@react-pdf/renderer** for proposal and invoice PDFs
- **SheetJS (xlsx)** for Excel import/export
- **Resend** for emails
- **Vercel Cron** (or Supabase scheduled functions) for the daily jobs
- **Zod** for all form and API validation
- **date-fns** for dates. All dates in **Asia/Dubai** time. Money in **AED**, stored as integers in fils (1 AED = 100 fils), shown as `AED 12,500`.

Put secrets in `.env.local` and give me a `.env.example`.

**Email safety:** while `EMAIL_LIVE` is not `true`, never send real emails. Save every email to an `email_outbox` table and show it on an "Outbox" page, so I can see exactly what would have gone out.

## 2. Look and feel

**Match `docs/design/FinApt_Dashboard_Plan.png` exactly** (approved by the department). Use these design tokens:
light grey page `#E9EBEF`, white panels, soft grey cards `#F7F8FA`, thin borders `#ECEDF0`, rounded corners (14–16px), Inter font, near-black text `#16181D`, grey secondary text `#8C919C`, **one teal accent `#14B8A6`** (buttons, active menu icon). No gradients, no heavy shadows. Status tags are small soft pills: red for overdue or urgent, amber for due soon, grey for neutral, green for done, blue for "watch". Each tax has one small colour dot: CT gold `#C9A35A`, VAT blue `#4C7BE8`, TP purple `#8E74E0`, E-invoicing green `#3FB592`, Pillar Two grey `#C8C8CC`.

The calculator keeps its own content and order, but uses the same colours, font and spacing so it looks like part of the same app. **Yellow boxes** stay: every field that still needs an answer from staff is yellow until answered (same in the calculator and in the client forms).

**Layout:** a fixed left sidebar plus the main area. It must work on a laptop screen; on mobile the sidebar collapses into a menu button.

**Sidebar menu (in this order):**
- Dashboard
- My Work (shows a count of my open tasks)
- Calendar
- Clients
- **Services** (one group that opens to show): Corporate Tax, VAT, Transfer Pricing, E-invoicing, Pillar Two (greyed out, labelled "On hold")
- Proposals
- Payments
- Team (Head of department and Admin only)
- Settings (Admin only)
- Outbox (Admin only, while `EMAIL_LIVE` is off)

**Every card, number and row on the dashboard is clickable** and opens the filtered list of tasks behind it.

## 3. Roles and permissions

| Role | Sees | Can do |
|---|---|---|
| Admin | Everything, including Settings | Manage users, services, fees, templates, deadlines, holidays, rates |
| Head of department | All clients, all tasks, Team panel, reports | Assign and reassign work, approve before filing, approve proposals below the minimum fee |
| Staff | All clients; My Work shows their own tasks | Work on their tasks, create proposals and clients; can't delete anything or change Settings |

Enforce this in **both** the UI and Supabase RLS policies. No one can hard-delete clients, tasks, proposals or payments: use `archived_at` instead.

**Audit log:** every create, update, stage change, reassignment, calculator edit and approval writes a row to `audit_log` (who, when, what changed: before and after values). Show it as a "History" tab on clients and tasks. Do it with database triggers, so no screen or API call can skip it, and make the log impossible to change or delete (even for the service role).

## 4. Data model (Supabase tables)

Create migrations for these. Add `created_at`, `updated_at` and `archived_at` to every table.

- `profiles`: id (= auth user), full_name, email, role (`admin` | `head` | `staff`), active
- `clients`: legal_name, trade_name, client_type (mainland / free zone / QFZP / individual / group member), trade_license_no, trade_license_expiry, emirates_id_no, emirates_id_expiry, passport_no, passport_expiry, ct_trn, vat_trn, financial_year_end (month + day), tax_treatment (`standard` | `sbr` | `qfzp` | `exempt`), vat_tax_period (`monthly` | `quarterly`, plus the client's own period start month), address, status (`onboarding` | `active` | `waiting_on_client` | `not_responding` | `inactive`), owner_id (staff), parent_client_id (linked group companies), last_12m_revenue_aed, last_12m_taxable_sales_aed, notes
- `client_contacts`: client_id, name, role, email, phone, is_primary
- `client_documents`: client_id, task_id (optional), doc_type (Emirates ID, Passport, MOA, AOA, Trade License, Certificate of Incorporation, etc.), file_path (Supabase Storage), expiry_date, uploaded_by, received_at
- `communications`: client_id, task_id (optional), channel (email / call / WhatsApp / meeting), summary, by_user, at
- `services`: code (e.g. `CT-1.4`), tax (`CT` | `VAT` | `TP` | `P2` | `EINV`), name, tracker_type, default_fee_aed, scope_text, assumptions_text, exclusions_text, is_recurring, enabled (Pillar Two services are seeded with `enabled = false`)
- `service_checklist_items`: service_id, kind (`document` | `information`), label, required (bool). Seed from `Tax_Services_Details.docx`.
- `tracker_types`: name, stages (ordered array), expected_days, warn_day, escalate_day
- `deadline_rules`: service_id, description, rule_type (`months_after_year_end` | `days_after_period_end` | `days_after_event` | `business_days_after_event` | `months_after_event` | `fixed_date` | `manual`), value, confirmed_by_tax_team (bool, default false)
- `tasks`: client_id, service_id, period_label (e.g. "FY 2025", "Q3 2026"), period_start, period_end, stage, assignee_id, reviewer_id, legal_deadline, expected_end, started_at, last_update_at, status (`open` | `waiting_on_client` | `with_fta` | `done` | `closed` | `skipped`), skip_reason, fta_reference, fta_query_reply_by, recurrence_id, notes
- `task_checklist`: task_id, checklist_item_id, label, received (bool), received_at, document_id
- `task_comments`: task_id, user_id, body
- `recurrences`: client_id, service_id, frequency (`monthly` | `quarterly` | `yearly` | `every_14_days`), anchor_date, next_run, active, stopped_reason
- `reminders`: task_id or client_id, audience (`client` | `staff` | `head`), kind, scheduled_for, sent_at
- `notifications` (updates feed): user_id (null = everyone), kind, title, body, link, read_at
- `proposals`: ref_no (`FA-TAX-YYYY-NNNN`, auto), client_id, status (`draft` | `pending_approval` | `sent` | `accepted` | `rejected` | `expired`), payment_term (`advance_100` | `on_submission` | `on_completion` | `split_50_50` | `retainer`), retainer_frequency, valid_until, subtotal, vat_amount, total, body_overrides (JSON for edited sentences), sent_at, accepted_at, renewed_from_id, approved_by
- `proposal_lines`: proposal_id, service_id, description, quantity (e.g. 4 for 4 quarterly VAT returns), unit_fee, line_total
- `bundles`: name, list of service_ids and quantities (e.g. "CT return + 4 VAT returns")
- `credit_notes`: invoice_id, credit_note_no (sequential), reason, amount, vat_amount, total, issued_at
- `tax_rules`: see section 5A
- `invoices`: proposal_id, task_id (optional), client_id, invoice_no (sequential, no gaps), date_of_supply, amount, vat_amount, total, issued_at, due_at, einvoice_status, status (`to_raise` | `raised` | `partly_paid` | `received` | `overdue` | `no_charge`), no_charge_reason
- `payments`: invoice_id, amount, paid_at, method, receipt_path
- `einvoicing_engagements`: client_id, provider_name, go_live_date, fee_owed_to_finapt, status. FinApt **does not** do the e-invoicing. It only tracks the payment it is owed by the third-party provider.
- `calculations`: task_id (null for standalone), client_id, type (`ct` | `vat`), version, workspace_json (the calculator's full saved state), result_json (tax payable, VAT boxes, flags), input_document_ids, status (`draft` | `in_review` | `approved` | `superseded`), prepared_by, reviewed_by, reviewed_at, review_comment
- `calculation_lines`: calculation_id, account, label, amount, suggested_treatment, final_treatment, source (`auto` | `manual`), edited_by, edit_reason, excluded (bool)
- `public_holidays`: date, name (Admin edits this; used for business-day counting; UAE weekend is Saturday and Sunday)
- `settings`: key/value for thresholds (see below), email sender, minimum fee for approval, etc.
- `email_outbox`: to, subject, html, related client/task/proposal/invoice, status, created_at, sent_at
- `audit_log`: user_id, entity, entity_id, action, before, after, at

## 5. Services and trackers (seed data)

Seed these 25 services plus E-invoicing, each linked to a tracker type:

**Corporate Tax (CT)**
- 1.1 CT Registration → Registration
- 1.2 CT Deregistration → Deregistration
- 1.3 CT Amendment → Compliance (EmaraTax portal amendment)
- 1.4 CT Return Preparation & Filing → Return (recurring yearly)
- 1.5 CT Reconsideration / Complaint → Compliance
- 1.6 CT Penalty Waiver / Instalment Request → Compliance
- 1.7 CT Advisory & Consultation → Advisory

**VAT**
- 2.1 VAT Registration → Registration
- 2.2 VAT Deregistration → Deregistration
- 2.3 VAT Registration Amendment → Compliance (EmaraTax portal amendment)
- 2.4 VAT Return Preparation & Filing → Return (recurring per the client's tax period)
- 2.5 VAT Refund Claim → Compliance
- 2.6 VAT Health Check / Compliance Review → Advisory
- 2.7 VAT Reconsideration / Complaint → Compliance
- 2.8 VAT Penalty Waiver / Instalment Request → Compliance
- 2.9 VAT Advisory & Consultation → Advisory

**Transfer Pricing (TP)**
- 3.1 TP Benchmarking → TP Benchmarking
- 3.2 TP Advisory & Consultation → Advisory

**Pillar Two: seed all six but set `enabled = false`.** They show in the menu as "On hold" and cannot have tasks or proposals created yet.
- 4.1 Applicability Assessment, 4.2 UAE DMTT Impact Assessment, 4.3 DMTT Registration / Deregistration, 4.4 DMTT Computation & Compliance Filing, 4.5 DMTT Health Check, 4.6 DMTT Advisory

**E-invoicing**
- E-invoicing (third-party provider) → E-invoicing tracker

**Tracker types**

| Tracker | Stages | Expected time | Warnings |
|---|---|---|---|
| Registration | Docs → Received → Submitted → FTA query → Approved | ~28 days | |
| Deregistration | Docs → Final return → Submitted → With FTA → Approved | ~120 days | follow-up every 14 days while With FTA |
| Return | Data → Received → Prepared → Reviewed → Client OK → Filed | CT: start 4 months before deadline; VAT: start on day 1 | |
| Compliance | Change noted → Docs received → Updated on EmaraTax → FTA review → Approved | ~21 days | |
| TP Benchmarking | Requested → Data received → In progress → Delivered | 7 days (India team) | warn day 5, escalate day 7 |
| E-invoicing | Client referred → Provider engaged → Payment due → Payment received | set per provider agreement | |
| Advisory | Question → Researching → Advice sent → Closed | set per service | |

All deadlines, thresholds, rates and penalties come from section 5A. Never hard-code them anywhere else.

## 5A. UAE tax law: rules the app must follow exactly

This app is used by a UAE tax firm, so every rule below must be applied **exactly**. These rules were checked against official sources in November 2026.

**How to store the rules:**
- Put every rule in a `tax_rules` table: `key`, `value`, `unit`, `legal_reference` (law and article), `source_url`, `effective_from`, `effective_to`, `confirmed_by_tax_team` (default `false`), `confirmed_by`, `confirmed_at`.
- **Rules are versioned by date.** A calculation or deadline always uses the rule in force for that tax period or event date, never just "the latest". For example, late payment for a period before 14 April 2026 used the old penalty rules.
- Only Admin can change a rule. A change creates a new version and never overwrites the old one. Every change is written to the audit log.
- Any deadline or figure that comes from an unconfirmed rule shows a small yellow tag "Not yet confirmed by the tax team". The Head of department confirms each rule once in Settings.
- Every rule has a "Source" link that opens the law or FTA page.
- If no rule exists for a case, show "Enter deadline manually". **Never guess a legal deadline.**

**Counting days (this is where most bugs happen; get it exactly right):**
- **Business days** = Monday to Friday, excluding UAE public holidays in the `public_holidays` table. Saturday and Sunday are the weekend.
- **Calendar days** count every day.
- "Within N days/months **of** an event" starts counting the day **after** the event.
- Month arithmetic is end-of-month aware: 9 months after 31 March = 31 December; 9 months after 30 June = 31 March; 3 months after 30 November = 28 or 29 February.
- If a legal deadline falls on a weekend or public holiday, still show the legal date, plus a note "falls on a non-working day". Do not move it automatically; the tax team decides (store this as setting `shift_deadline_on_holiday`, default `false`).
- All dates are in Asia/Dubai time. Store dates as `date`, not timestamps, so time zones can never shift them by a day.
- Admin must load the official UAE public holidays each year. Islamic holidays move with the moon sighting, so show a dashboard warning if next year's holidays haven't been entered by 1 December.

### Corporate Tax (Federal Decree-Law No. 47 of 2022 and its decisions)
| Rule | Value |
|---|---|
| CT rate | 0% on taxable income up to AED 375,000; 9% on the amount above |
| CT registration: resident company or free zone company incorporated on or after 1 March 2024 | within 3 months of incorporation (FTA Decision No. 3 of 2024) |
| CT registration: foreign company managed and controlled in the UAE | within 3 months of the end of its financial year |
| CT registration: resident natural person with business turnover > AED 1,000,000 in a calendar year | by 31 March of the following year |
| CT registration: non-resident with a permanent establishment | within 6 months of the PE existing |
| CT registration: non-resident with nexus (UAE immovable property income) | within 3 months |
| Late registration penalty | AED 10,000 |
| CT return and payment | within 9 months of the end of the tax period |
| CT deregistration | within 3 months of cessation |
| Small Business Relief | revenue ≤ AED 3,000,000 in the tax period **and** in every earlier tax period; available for tax periods starting on or after 1 June 2023 and **ending on or before 31 December 2029** (Ministerial Decision No. 131, Aug 2026, amending Ministerial Decision No. 73 of 2023). It is an election. Not available to Qualifying Free Zone Persons or members of multinational groups with consolidated revenue ≥ AED 3.15 billion. |
| Entertainment expenses | only 50% deductible |
| Fines and penalties | not deductible (except compensation for damages or breach of contract) |
| Donations to non-qualifying bodies | not deductible |
| Net interest cap | net interest expense deductible up to the greater of 30% of adjusted EBITDA or AED 12,000,000; disallowed excess carried forward up to 10 years |
| Tax losses | offset up to 75% of taxable income in a period, before relief |
| Qualifying Free Zone Person | 0% on qualifying income, 9% on non-qualifying income; loses QFZP status if non-qualifying revenue exceeds 5% of total revenue or AED 5,000,000, whichever is lower |
| Record keeping | 7 years from the end of the tax period |

### VAT (Federal Decree-Law No. 8 of 2017, as amended by Federal Decree-Law No. 16 of 2025, in force 1 January 2026)
| Rule | Value |
|---|---|
| Standard rate | 5% |
| Mandatory registration | taxable supplies and imports > AED 375,000 in the past 12 months, or expected in the next 30 days; apply within 30 days |
| Voluntary registration | > AED 187,500 (supplies or expenses) |
| Late registration penalty | AED 10,000 |
| Return and payment | by the 28th day after the end of the tax period |
| Deregistration | apply within 20 business days of the event (e.g. stopping taxable supplies, falling below the threshold) |
| Late deregistration penalty | AED 1,000 per month late, capped at AED 10,000 |
| Reverse charge | from 1 January 2026, self-invoicing for reverse-charge supplies is no longer required |
| Excess recoverable input tax | can be carried forward or refunded for **5 years** from the end of the tax period it arose in; after that it expires |
| Tax invoice | must be issued within 14 days of the date of supply |

### Tax procedures (Federal Decree-Law No. 17 of 2025, in force 1 January 2026; Executive Regulation amended by Cabinet Decision No. 17 of 2026, in force 1 April 2026)
| Rule | Value |
|---|---|
| Update tax record (EmaraTax portal amendment) | within 20 business days of the change |
| Reconsideration request | within **40 business days** of the FTA decision; the FTA has up to 45 business days to reply (it can extend) |
| Refund claim | within **5 years** from the end of the relevant tax period, otherwise the right expires |
| Transitional refunds | refund or credit claims whose 5-year period has expired, or expires by 31 December 2026, can be filed until **31 December 2026** (covers roughly tax years 2018 to 2020) |
| FTA refund decision | within 20 business days of the application (it can extend); repayment starts within 5 business days of approval |
| Voluntary disclosure for an over-claimed refund | within 20 business days of becoming aware; if the excess is AED 10,000 or less and can be fixed in the next return, the return can be used instead |
| FTA audit and assessment window | 5 years from the end of the tax period (with exceptions) |

### Administrative penalties (Cabinet Decision No. 129 of 2025, in force 14 April 2026)
Use these for violations on or after 14 April 2026. Keep the older rules as earlier versions with an `effective_to` date.
| Violation | Penalty |
|---|---|
| Late payment of payable tax | 14% per year, about 1.167% per month, on the unpaid tax |
| Late return filing | AED 1,000 first time; AED 2,000 if repeated within 24 months |
| Failure to update the tax record | AED 1,000; AED 5,000 if repeated within 24 months |
| Incorrect tax return | AED 500 (waived if corrected before the due date, or by voluntary disclosure with no tax difference) |
| Voluntary disclosure | 1% per month on the tax difference, from the due date until submission |
| Disclosure after an audit notice | 15% fixed, plus 1% per month |
| Record keeping failure | AED 10,000; AED 20,000 if repeated within 24 months |
| E-invoice or e-credit note procedure failure | AED 2,500 per case |

On the slip board, show the **penalty at risk** next to each item that is about to miss a deadline (e.g. "AED 10,000 if late"), using the rule in force on the deadline date.

### Transfer Pricing
- Arm's length principle applies to transactions with related parties and connected persons.
- TP disclosure form is filed with the CT return when related-party transactions are above the thresholds set in Settings (tax team to confirm the current figures).
- Master file and local file are required if the business's revenue is ≥ AED 200,000,000 **or** it is part of a group with consolidated revenue ≥ AED 3,150,000,000. They must be given to the FTA within 30 days of a request.

### E-invoicing (Ministerial Decisions No. 243 and 244 of 2025, as amended May 2026)
FinApt does **not** run e-invoicing for clients. It only tracks what the provider owes FinApt. Still show these dates on each e-invoicing client so the team can warn them:
| Group | Appoint an Accredited Service Provider by | Go-live |
|---|---|---|
| Revenue ≥ AED 50,000,000 | 30 October 2026 (moved from 31 July 2026) | 1 January 2027 |
| Revenue < AED 50,000,000 | 31 March 2027 | 1 July 2027 |
| Government entities | 31 March 2027 | 1 October 2027 |

FinApt's **own** invoices will also need to go through an Accredited Service Provider once FinApt's group date arrives. So build the invoice module so it can later send invoices to an ASP. Do not build the ASP connection now; add an `einvoice_status` field and a TODO.

### Pillar Two / DMTT (on hold; store the rules only, build nothing)
- In scope: groups with consolidated revenue ≥ EUR 750 million in at least 2 of the 4 previous years; 15% minimum effective tax rate.
- Registration: 7 months after the end of the first in-scope financial year. Transitional deadline: 30 November 2026 (FTA Decision No. 12 of 2026).
- Return and payment: 15 months after year end (18 months for the first year).

### FinApt's own tax invoices
FinApt's invoices to its clients must be valid UAE tax invoices:
- The words "Tax Invoice", FinApt's name, address and TRN, a sequential invoice number with **no gaps and no reuse**, issue date, date of supply, client name, address and TRN (if registered), description, amount before VAT, VAT rate 5% and VAT amount in AED, and total.
- Issued within 14 days of the date of supply.
- A mistake is fixed by issuing a tax credit note; an invoice is never edited or deleted after it has been issued.
- VAT is rounded to 2 decimals per invoice (half-up), never per line in a way that changes the total.

### Proposals and engagement
- Proposal fees are shown before VAT, then VAT 5%, then the total in AED.
- Proposal numbers and invoice numbers are generated by the database in a transaction, so two people clicking at the same time can never get the same number.

### Client data protection (Federal Decree-Law No. 45 of 2021, UAE Personal Data Protection Law)
The app stores Emirates IDs, passports and financial data, so:
- Store documents in a **private** Supabase Storage bucket. Files open only through signed URLs that expire after 10 minutes.
- Mask Emirates ID and passport numbers in lists (`784-****-****-12`). Show the full number only on the client page, to logged-in staff, and log who viewed it.
- Retention: keep tax records for at least the legal period (7 years for CT; and longer while a refund or audit is open). Never auto-delete. Admin can export a client's data on request.
- Turn on Supabase backups (point-in-time recovery) and document how to restore.
- The hosting region is a management decision; put it in the README as a question for FinApt management.

## 6. What each page does

### Dashboard
Staff see their own work; Head and Admin see everyone's, with a toggle "My work / Everyone".
- **4 summary cards:** Due in 14 days · Stuck with the FTA · Client not responding · Done but not billed (AED)
- **Don't let it slip** (sorted most urgent first, max 10 rows, "See all" link):
  - task past its expected time ("Day 131 of ~120")
  - FTA query with a reply deadline
  - registration deadlines
  - task with no update in 14 days
  - client silent for 14+ days
  - trade licence / Emirates ID / passport expiring within 30 days
  - taxable sales ≥ 90% of AED 375,000 in 12 months (must register for VAT within 30 days of passing it)
  - revenue ≥ 90% of AED 3,000,000 for an SBR client (above it they lose Small Business Relief)
  - proposal sent with no reply in 14 days
  - TP benchmarking on day 5+ of 7
  - reconsideration windows closing (40 business days from the FTA decision)
  - refund or excess input tax close to its 5-year limit, and old refund claims that must be filed by 31 Dec 2026 under the transitional rule
  - e-invoicing clients that haven't appointed a provider before their deadline
  - next year's public holidays not entered yet (Admin only)
- **Services at a glance:** one row per tax: open, due soon, overdue, filed this month. Pillar Two shows "On hold".
- **Updates feed:** new repeating tasks, stage changes, documents received, approvals, rule changes, work assigned to you. Optional daily summary email per user.
- **Money:** invoiced, received, outstanding, done but not billed (this month)
- **Mini calendar** linking to the Calendar page

### My Work
My tasks as a list and as a board (columns = stages, drag to move). Filters: tax, service, client, due date, status.

### Calendar
Month, week and list views. Colours: government deadlines red, client items blue, internal reviews green, reminders grey. Clicking an item opens the task.

### Clients
- List with search (name, TRN, licence no.), filters (status, tax treatment, owner, service), and bulk actions (e.g. "Email this quarter's VAT data request to every VAT client").
- **Add client** form with all the fields in the `clients` table, split into tabs: Company, Identity (Emirates ID, passport, MOA, AOA), Tax (CT TRN, VAT TRN, FYE, tax treatment, VAT period), Contacts, Group.
- **Client page:** header with status and owner; tabs for Overview (next deadlines, what we're waiting for), Services (past and open tasks), Documents (with expiry dates and upload), Communication log, Fees & payments, History.
- **Excel import:** upload `Client_Record.xlsx`, preview the rows, map the columns to fields, flag duplicates by TRN or licence number, then import. Also allow export of the client list to Excel.

### Services (one page per tax)
The task list for that tax, grouped by service, with a tracker view (stages as columns). "New task" button: pick client → pick service → the checklist from the service is copied in, the legal deadline is calculated from the rule, and the expected end comes from the tracker type.

### Task page
- Stage bar along the top (click to move to the next stage; going backwards needs a reason)
- Timeline: "Day X of ~Y", the legal deadline, a countdown and the expected end
- Checklist of required documents and information, tick when received, attach the file
- Assignee, reviewer, FTA reference, FTA query reply-by date
- Comments, communication log, history
- Buttons: "Request missing documents" (sends the client email), "Send draft for client approval", "Mark filed"
- For CT and VAT return tasks: an "Open calculator" button

### Repeating work
A daily job creates new tasks on time:
| Repeats | Created | Then |
|---|---|---|
| VAT return | Day after each tax period ends (the client's own periods) | Data request email; due 28 days later |
| CT return | Day after the financial year ends | Data request, reminders; due 9 months later |
| Licence and retainer renewals | 30 days before expiry | Client or staff reminded |
| Deregistration follow-up | Every 14 days while With FTA | Staff reminded to check EmaraTax |

A new period's task copies last period's notes and checklist. Staff can skip a period or stop a repeat, and must give a reason. Each new task appears in the updates feed.

### Reminders (daily job, same for every service)
- **Client:** missing documents on day 3, 7 and 14, then client status becomes "Not responding"
- **Staff:** 14, 7 and 1 days before a deadline, and when a task has had no update for 14 days
- **Head of department:** anything overdue or past its expected time
- Never send the same reminder twice. Log each one.

### Client emails (no login, ever)
Templates (editable in Settings, with placeholders like `{{client_name}}`): document checklist → reminder → "We received your documents" → draft for your approval → "Filed / approved" → invoice. All emails go through the outbox rule in section 1.

### Proposals
- Staff steps: 1) choose an existing client or add a new one (it is saved to Clients) 2) tick services, e.g. CT Return Filing and VAT Returns × 4, or pick a bundle 3) check or change fees 4) pick the payment term 5) **Preview PDF** 6) edit any sentence, then **Send for approval** or **Send to client**.
- The proposal fills itself from: client record (name, TRN, year end, address), each service's standard scope, assumptions and exclusions (editable), each service's document checklist, default fees, VAT 5% and total, payment term, and an automatic reference `FA-TAX-2026-0142`.
- If any fee is below the minimum set in Settings, the proposal must be approved by the Head before it can be sent.
- Tracker: Draft → Sent → Accepted / Rejected / Expired. No reply in 14 days shows on the slip board. Past `valid_until` becomes Expired.
- **On Accepted:** create the tasks, set up the repeats, email the checklist to the client, and create invoice records according to the payment term.
- **Renewals:** "Renew" creates next year's draft from last year's proposal.
- PDF: clean, A4, FinApt name at the top, the sections above, page numbers.

### Payments
The payment term decides when "Raise invoice" appears:
| Payment term | "Raise invoice" appears |
|---|---|
| 100% advance | When the proposal is accepted (task shows "Hold until paid") |
| On submission | When the task reaches Filed |
| Upon completion | When the task is closed |
| 50% advance, 50% on draft | Half on acceptance, half when the draft goes to the client |
| Retainer | Same date every month or quarter |

- Every invoice is a valid UAE tax invoice (see "FinApt's own tax invoices" in section 5A). Anything "To raise" for more than 10 days goes on the slip board, because the law allows only 14 days from the date of supply.
- Statuses: To raise → Raised → Partly paid → Received / Overdue, or No charge with a reason (e.g. covered by the CSP package)
- Record amount, date, method and receipt; partial payments supported
- Reminders: client at 7, 14 and 30 days past due; Head at 30+ days
- E-invoicing engagements show here as amounts owed to FinApt by the provider
- Export to Excel. Keep the structure simple so it can sync with accounting software later.

### Calculators (staff stay in control) — bring in the existing calculator

The calculator in `calculator/` is finished and tested. **Move it in; do not rebuild it.** The calculator suggests; staff decide.

**What it already does (keep all of it):**
- CT return: reads trial balances, financial statements, ledgers, related-party lists and VAT sheets (Excel/CSV), and PDF documents (auditor's report, director's confirmation, notes); fills the client profile from the documents and cross-checks them; flags conflicts instead of guessing; applies 50% entertainment, fines added back, interest cap (greater of AED 12M or 30% EBITDA), exempt income, losses up to 75%, SBR (all 5 conditions incl. resident person and 31 Dec 2029), QFZP, foreign tax credit; 0% up to AED 375,000 and 9% above; currency detection and conversion to AED; working papers to Excel and PDF.
- VAT return: sales, purchase and import registers → VAT201 boxes 1a–1g, 3, 4, 5, 6, 8–14; blocked input VAT (Art. 53), held VAT with no valid tax invoice (Art. 55), duplicates, wrong VAT %, missing TRNs.
- Staff can accept, edit, exclude or add any line, remap accounts, answer the yellow questions, choose elections and compare options.

**How to bring it in:**
1. Copy `calculator/src/engine/` to `lib/calculator/engine/` **unchanged**, and its tests and fixtures to `tests/calculator/`. Make them run in this project's Vitest. All 360 tests must pass before you change anything else.
2. Bring the React screens from `calculator/src/components/` in as client components (`'use client'`) under `components/calculator/`. Pages:
   - `/tasks/[id]/calculator`: the calculator opened from a CT or VAT return task ("Open calculator" button). It starts with the client's details already filled from the client record (legal name, TRNs, financial year end, client type, tax treatment, VAT period). Fields filled this way show "from client record".
   - `/calculator`: a standalone calculator for quick checks (not saved to a client).
3. Saving: the calculator currently saves to the browser (localStorage). Replace that with Supabase:
   - `calculations` and `calculation_lines` tables (see section 4), linked to the task.
   - Uploaded files go to the private storage bucket, linked to the client's documents.
   - Each save is a version. "Send for review" sets `in_review`; the reviewer approves or sends it back with a comment. An approved calculation is read-only; a change creates a new version.
   - Every staff edit (amount, treatment, excluded line, manual line, answered question) keeps its reason and who made it (the engine already stores reasons), and writes to the audit log.
4. Tax figures: the calculator's numbers live in `calculator/src/engine/settings.ts`. They must come from the `tax_rules` table (section 5A), versioned by date. Load the rules for the task's tax period and pass them to the engine. Keep `settings.ts` only as the test fallback, and add a test that checks every value in `settings.ts` equals the seeded `tax_rules` value, so the two can never drift apart.
5. Approved results flow back into the app:
   - The task shows the tax payable, the VAT payable or refundable, and a link to the working papers.
   - "Mark filed" is blocked until the calculation is approved by the reviewer.
   - The client record is updated only when staff click "Save to client record" (e.g. revenue for the last 12 months, SBR election). Never silently.
6. Keep the calculator's safety rules: client name is never filled in automatically (a "Use … from the file" button instead); its exports (`CT-…`, `VAT-…` files) are refused as inputs; conflicting documents are flagged, never guessed.
7. **Pillar Two (DMTT) calculator: do not build.** Show a disabled card: "Planned. On hold while Pillar Two is under review."

**These results must stay exactly the same after the move** (they are in the calculator's tests and fixtures):

| Test file | Expected |
|---|---|
| `Test_Al_Noor_Trading_FY2025.xlsx` | CT AED 44,010 (46,260 after "No evidence" on consultancy) |
| `UAE_Corporate_Tax_Test_Pack_2025.xlsx` (Desert Star) | CT AED 17,550 · VAT payable AED 44,500; with SBR elected and both questions answered: AED 0 |
| `VAT_Test_Pack_Q3_2026.xlsx` | VAT payable AED 6,500 (output 40,000, input 33,500, blocked 6,500, held 400) |
| `desert-star/` (records + 3 PDFs) | SBR applied → CT AED 0 (AED 4,140 with SBR off); no conflicts |
| `harbourline/` (records + 3 PDFs) | CT AED 62,910; foreign branch Yes, certificates No, ownership change Yes, no conflicts |
| Trial balance in USD, profit USD 500,000 | AED 1,836,250 → CT AED 131,513 |

### Team (Head and Admin)
- A table of each employee: open, due this week, overdue, waiting on client, filed this month
- One-click reassignment (single task or bulk)
- Approvals queue (proposals below the minimum fee, calculations waiting for review, filings waiting for sign-off)
- Monthly report (tasks filed per person and per tax, revenue invoiced and received), exportable to Excel and PDF

### Settings (Admin)
Users and roles · services (fees, scope wording, checklists, enable/disable) · tracker types and stages · deadline rules (with the "confirmed by tax team" switch) · thresholds and rates · public holidays · bundles · email templates · minimum fee for approval · company details for PDFs.

## 7. Demo data

Create a seed script (`npm run seed`) with clearly fake data:
- 5 users: 1 Admin, 1 Head of department, 3 Staff
- 40 fake clients (names like "Al Noor Trading LLC", "Marina Foods FZE"), with different tax treatments, year ends, VAT periods and statuses, some with documents expiring soon, one close to AED 375,000 sales, one SBR client close to AED 3M revenue
- Tasks across every tracker and stage, including some overdue, some past expected time, one FTA query due in 4 days, one TP benchmarking on day 5
- 8 proposals in different statuses, invoices and payments in every status
- 2 e-invoicing engagements

Add a "DEMO DATA" banner at the top when the demo seed is loaded, and `npm run seed:reset` to wipe it.

## 8. Phases and tests

Work in this order. After each phase run the tests, show me the results, and wait for "next".

**Phase 1: Foundation**
Project setup, Supabase schema and migrations, auth (login, logout, forgot password), roles, RLS, layout, sidebar, audit log, settings tables, seed script, `npm run create-admin` (creates the first admin login from the terminal).
*Test:* log in as each role; Staff can't open Settings or Team; a direct API call as Staff to change Settings is refused; demo data loads.

**Phase 2: Clients**
Client list, add/edit, client page with tabs, documents upload with expiry, contacts, communication log, Excel import and export.
*Test:* add a client with Emirates ID, passport, MOA and AOA; upload a document with an expiry date; import `Client_Record.xlsx` and catch a duplicate TRN; export to Excel.

**Phase 3: Services, trackers and tasks**
Services seed, tracker types, deadline rules, business-day counting with holidays, task create/edit, stage moves, checklist, task page, My Work list and board, the Services pages.
*Test:* a CT return for FYE 31 Dec 2025 gets a deadline of 30 Sep 2026; FYE 31 Mar 2026 → 31 Dec 2026; a reconsideration for an FTA decision dated 1 Dec 2026 counts 40 business days, skipping weekends and the holidays in the table; a VAT amendment on Fri 20 Nov 2026 gets 20 business days later (skipping weekends and holidays); a deregistration started 131 days ago shows "Day 131 of ~120" in red; Pillar Two services can't be selected.

**Phase 4: Repeating work, reminders, emails, calendar**
Recurrence job, reminder job, email templates, outbox, notifications feed, calendar.
*Test:* run the daily job for a fake date and see the new VAT return tasks; a client missing documents gets reminders on day 3, 7 and 14 and is then marked "Not responding"; no duplicate reminders when the job runs twice; nothing is sent while `EMAIL_LIVE` is off.

**Phase 5: Dashboard**
Summary cards, Don't let it slip, Services at a glance, updates feed, money, mini calendar, My work / Everyone toggle.
*Test:* every number matches the list it opens; the near-threshold clients from the seed appear on the slip board.

**Phase 6: Proposals**
Builder, bundles, PDF, approval rule, tracker, on-accept actions, renewals.
*Test:* build CT return + 4 VAT returns at AED 5,000 + 4 × 1,500 → subtotal 11,000, VAT 550, total 11,550; a fee under the minimum forces approval; accepting creates the tasks, repeats and invoice records; a 15-day-old sent proposal shows on the slip board.

**Phase 7: Payments**
Invoices, payment terms logic, partial payments, reminders, e-invoicing amounts, exports.
*Test:* each payment term makes "Raise invoice" appear at the right moment; a partial payment sets "Partly paid"; a 31-day overdue invoice alerts the Head.

**Phase 8: Calculators (bring in the existing calculator)**
Move the calculator in as described in section 6 → Calculators: engine and tests first, then screens, then saving to Supabase with versions and reviewer sign-off, tax figures from `tax_rules`, results back on the task; disabled Pillar Two card.
*Test first:* all 360 calculator tests pass inside this project, and every result in the "must stay the same" table matches, uploaded through the real screens (Playwright).
*Test (unit tests in `lib/tax-rules/`):* taxable income AED 1,000,000 → tax AED 56,250 ((1,000,000 − 375,000) × 9%); AED 300,000 → AED 0; entertainment of AED 20,000 adds back AED 10,000; losses can only cover 75% of taxable income; net interest above the greater of 30% of EBITDA or AED 12M is disallowed; an SBR client with revenue AED 2.5M → 0 tax, with AED 3.2M → SBR not allowed, and SBR is refused for a period ending after 31 Dec 2029 or for a QFZP. VAT: a 4% line, a missing TRN and a duplicate invoice are all flagged. An edit without a reason is refused; Filed is blocked without reviewer sign-off.

**Phase 9: Team panel, reports and polish**
Team table, reassignment, approvals queue, monthly reports, mobile layout, empty states, loading states, error messages, final security check of RLS.
*Test:* reassign 5 tasks at once and see it in the history; export the monthly report; review every page on a phone-sized screen.

**Phase 10: Legal and quality check**
Go through section 5A rule by rule. For each rule, show me where it lives in the code, which test proves it, and the test result. Then run the full test suite and the security checks below.
*Test:* print a table of rule | file | test name | pass/fail. Every row must pass.

## 9. Strict quality rules (no bugs in tax logic)

No software can promise zero bugs, so make bugs very hard to get in and very easy to catch:
- **TypeScript strict mode** everywhere, no `any`. Validate every form and API input with Zod on the server, not only in the browser.
- **Money:** integers in fils only. Never use floating-point numbers for money or tax. Round only at the end, half-up, to the fils.
- **All tax logic is pure functions** in `lib/tax-rules/` (deadlines, business days, CT calculation, VAT checks, penalties, SBR eligibility, thresholds). No database calls inside them, so they can be tested alone.
- **Unit tests (Vitest)** for every function in `lib/tax-rules/`. Include edge cases: leap years, 31st of the month, holidays right before a deadline, a deadline on a weekend, a period that straddles 14 April 2026 (old vs new penalties), SBR for a period ending 31 Dec 2029 (allowed) vs 31 Dec 2030 (not allowed), revenue exactly AED 3,000,000 (allowed) vs AED 3,000,001 (not allowed), taxable income exactly AED 375,000 (tax 0), losses exactly at the 75% cap.
- **End-to-end tests (Playwright)** for the main flows: log in per role, add client, create task, move stages, proposal to accepted, invoice to paid, CT calculator with reviewer sign-off.
- **Database safety:** use transactions for anything that changes several tables (accepting a proposal, raising an invoice). Add unique constraints (TRN, invoice number, proposal number). Add check constraints (amounts ≥ 0, valid statuses).
- **Daily jobs are idempotent:** running them twice on the same day must not create duplicate tasks, reminders or emails. Each job logs a run record.
- **RLS tests:** a test file that tries every forbidden action as Staff and confirms it is refused.
- **Issued invoices, filed returns, approved calculations and the audit log are read-only.** Corrections create new records.
- **CI:** a GitHub Actions workflow that runs type-check, lint, unit tests and end-to-end tests on every push. Nothing is "done" if CI is red.
- **Errors:** never show a blank screen. Log errors (e.g. Sentry), and show a plain message to the user.
- **Security:** rate-limit login, require strong passwords, log staff out after 8 hours idle, and offer two-factor login for Admin and Head.

## 10. Rules for you while building

- Never change a number in section 5A on your own. If you think a rule is wrong or missing, stop and ask me.
- Keep it simple and readable. I am a designer and frontend developer, not a tax expert, so explain anything tax-related in plain words in comments.
- Never invent tax rules. Use only the numbers in this prompt and put them in Settings so the tax team can change them.
- Show a clear empty state on every list ("No overdue tasks 🎉" is fine).
- Write a short `README.md`: how to create the Supabase project, apply the migrations (`npx supabase link` then `npx supabase db push`), fill `.env.local`, create the first admin, run it, seed, turn on real emails, and how the daily jobs run.
- Never put the Supabase **service role key** in browser code, in Git, or in a message. It is only used by the seed and create-admin scripts on my computer.
- Use only fake demo data until FinApt management approves where real client data is stored (Supabase region).
- At the end of each phase, give me: what you built, the test results, and anything I need to decide.

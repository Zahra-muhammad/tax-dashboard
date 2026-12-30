# FinApt Tax: admin panel

The FinApt Group Tax Department's internal app. It replaces the Excel tracker as the one place for clients, tasks, deadlines, proposals, payments and the team.

- **Staff only.** Roles: Admin, Head of department, Staff. Clients never log in; they only receive emails.
- **Built with:** Next.js 16 (App Router), TypeScript (strict), Tailwind CSS 4, Supabase (Postgres, Auth, Storage, Row Level Security), Zod, Vitest, Playwright.
- **The full brief:** [docs/BUILD_PROMPT.md](docs/BUILD_PROMPT.md). Work goes phase by phase.

## Preview without Supabase

To look around before connecting anything, run `npm install` and `npm run dev`, then open http://localhost:3000. While `.env.local` has no Supabase details, the app opens in **preview mode**:

- **Dashboard, My Work, Tasks and Clients** show the fake demo data (the same 40 clients as `npm run seed`). Other pages say "Not in the preview yet".
- The data lives in memory only: a real Postgres (PGlite) runs the same migrations inside `npm run dev`. Nothing is saved or sent, and no keys are needed.
- The first page takes about 10 seconds while that database is built; after that pages are quick. Restarting `npm run dev` starts it fresh.
- Use **View as** in the blue bar at the top to switch between the Admin, Head of department and Staff views.
- Preview mode never runs in a production build, and it switches off as soon as Supabase is set up (section 1).

## 1. One-time setup

You need Node.js 20.9 or newer.

### 1.1 Create the Supabase project

1. **Create a project** at supabase.com. Save the database password somewhere safe.
2. **Turn off public sign-up.** Go to Authentication → Sign In / Providers → Email and switch off **Allow new users to sign up**. Only an Admin creates staff accounts.
3. **Set the password rules.** Go to Authentication → Providers → Email (or Policies / Password security) and set the minimum length to **8**, with **no required characters**. The app asks only for 8 characters (the user's choice, 10 Dec 2026); if Supabase asks for more, it refuses passwords the app accepts and staff can't finish their first login.
4. **Switch on two-step login.** Go to Authentication → Multi-Factor and enable **TOTP (authenticator app)**.
5. **Set the app's address.** Go to Authentication → URL Configuration.
   - Site URL: your app's address, e.g. `http://localhost:3000`.
   - Redirect URLs: add `http://localhost:3000/auth/confirm` (and the live address later).
6. **Recommended: change the reset-password email** (Authentication → Emails → Reset password) so the link works in any browser:
   ```
   {{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=/reset-password
   ```
7. **Optional: idle sessions.** On a paid plan, set Authentication → Sessions → inactivity timeout to **8h**. The app also logs people out after 8 hours idle on its own.

### 1.2 Connect the app

Make a file called `.env.local` in the project folder with the values below (one `NAME=value` per line). Git ignores it, so it never goes to GitHub. Never paste it into a chat.

| Name | Where it comes from |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase → Project Settings → Data API (the project URL) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase → Project Settings → API Keys: the "anon" / "publishable" key |
| `SUPABASE_SERVICE_ROLE_KEY` | The same page: the "service_role" / "secret" key. Server and local scripts only |
| `SUPABASE_DB_URL` | Supabase → Connect → Session pooler → URI, with your database password. Local scripts only, never on Vercel |
| `JOBS_DB_URL` | The same address with the `finapt_jobs` login (section 5, Daily jobs) |
| `APP_URL` | `http://localhost:3000` on your computer; the live address on Vercel |
| `EMAIL_LIVE` | `false` until real emails should go out (section 4) |
| `RESEND_API_KEY`, `EMAIL_FROM` | Only for real emails (section 4) |
| `CRON_SECRET` | Any long random text (at least 16 characters) |
| `ASSISTANT_API_KEY`, `ASSISTANT_MODEL` | Optional: Claude in the assistant (section 6) |
| `OLLAMA_URL`, `OLLAMA_MODEL`, `OLLAMA_EMBED_MODEL` | Optional: a model on your own computer (section 6) |
| `FINAPT_BACKUP_DIR` | Optional: where `npm run backup` saves (empty = Documents\FinApt backups) |

```bash
npm install
npm run db:push                 # creates all tables, security rules and reference data
npm run create-admin            # creates the first Admin login (asks for email, name, password)
npm run seed                    # optional: loads clearly fake DEMO data
npm run dev                     # http://localhost:3000
```

**Creating the first Admin.** `npm run create-admin` asks for your email, your name and a password (twice). **Nothing shows on screen while you type the password**: that's on purpose, not frozen. Press Enter when you're done. To try the questions without creating anything, run `npm run create-admin:check` first. It never reads `.env.local` or connects.

If the password prompt doesn't work in your terminal, type the password into PowerShell's own masked box instead (it shows `*` as you type and isn't saved in your history), then pipe it in. Run these three lines, with your own email and name:

```powershell
$OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$pw = Read-Host "Password" -AsSecureString
"you@finapt.ae", "Your Name", [System.Net.NetworkCredential]::new("", $pw).Password | npm run create-admin
```

Don't add flags with `npm run create-admin -- ...`: PowerShell swallows the `--`, and npm then takes the flags for itself. That's why the check has its own script.

`npm run db:push` runs `npx supabase db push` with the connection string from `.env.local`. If you prefer the Supabase CLI's own way, use `npx supabase login`, then `npx supabase link --project-ref <your-project-ref>`, then `npx supabase db push`. Both apply the same files in `supabase/migrations/`.

**Keys.** Never commit `.env.local` or paste it anywhere: it holds the keys.

- **The service role key is server-only.** It's never a `NEXT_PUBLIC_` variable, never in a client component, never logged, never in Git and never pasted into a message.
  - Your local scripts use it: `create-admin`, `seed`, `seed:reset`.
  - On the server, only [lib/supabase/admin.ts](lib/supabase/admin.ts) reads it, and it checks who is asking first. Settings → Users checks again in the database that you're an Admin. The email sender checks that you're staff, or that the cron secret is present. The login limiter only counts failed logins.
  - `npm test` checks these rules in the code. `npm run test:bundle` checks, after a build, that the key isn't in any file the browser downloads.
- **The database owner's connection string (`SUPABASE_DB_URL`) stays on your computer** for `db:push`, `seed` and `seed:reset`. Don't put it on Vercel. The daily job uses its own limited role (section 5).

**Real client data.** Use only the fake demo data until FinApt management has approved where client data may be stored (the Supabase region, see section 7).

### 1.3 Two Supabase projects: test and live

Keep tests and demos away from real clients with **two separate Supabase projects**:

| | **finapt-tax-test** | **The live project** (e.g. `finapt-tax`) |
|---|---|---|
| Holds | Fake demo data, and the browser tests' `[TEST]` records | Real clients only (once FinApt management approves the region) |
| Marked as | `test`, with `npm run project:mark-test` | `live`, with `npm run project:mark-live` |
| `seed`, `seed:reset`, `test:cleanup` | run | **refuse to run** |
| `test:e2e` (browser tests), `test:rls` (live security tests) | run | **refuse to run** |
| `db:push`, `create-admin`, `jobs:run` | run | run |
| Its keys live in | `.env.local` on your computer | Vercel's environment variables, and `.env.live.local` on your computer for admin tasks only |

**How the mark works.** It is kept in the project's own database (the setting `project_environment`), not in an env file, so copying the wrong file can't fool it. You set it once from your computer: the script shows the project and asks you to type its ref. After that it can't be changed, from the app or by the script. A live project can never become a test project. `npm run project:check` shows which project an env file points at, and changes nothing.

**Setting up the test project (do this first).**

1. Create a Supabase project called **finapt-tax-test** (section 1.1) and put its keys in `.env.local` (section 1.2).
2. Run `npm run db:push`.
3. Run `npm run project:mark-test` and type the project ref when asked.
4. Run `npm run seed` for the demo data. The browser tests and demos run here.

**Setting up the live project (later, for real clients).**

1. Create a second project in the approved region, set up as in section 1.1.
2. Put its keys in a file called **`.env.live.local`**. Like `.env.local`, it is git-ignored. Never put live keys in `.env.local`.
3. Run the admin scripts against it by naming that file first (PowerShell):

   ```powershell
   $env:FINAPT_ENV_FILE = ".env.live.local"
   npm run db:push
   npm run project:mark-live
   npm run create-admin
   Remove-Item Env:FINAPT_ENV_FILE
   ```

4. Give Vercel the live keys (Project → Settings → Environment Variables).

`.env.local` keeps pointing at finapt-tax-test, so `npm run dev` and every test always use the test project. `FINAPT_ENV_FILE` only changes which file the scripts in `scripts/` read; `npm run dev` always reads `.env.local`. Even if live keys end up in `.env.local` by mistake, the test and seed scripts refuse, because the project is marked live.

## 2. Demo data

`npm run seed` creates 5 logins, 40 fake clients, tasks across every tracker and stage, 8 proposals, invoices in every status, payments and 2 e-invoicing engagements. The app shows no banner for it (by choice): remove it from the terminal when you're done. `npm run seed:reset` removes the demo rows and logins, the browser tests' `[TEST]` data (with everything attached to it, and its uploaded files), and nothing else. If any real record points at them (for example a real client owned by a demo login), it removes nothing and lists those records: give them to a real staff member, then run it again. `npm run seed:reset:check` shows what it would remove, without changing anything.

**Bringing in the company's own clients.** Clients → Import from Excel. Download the template (or upload the team's own tracker as it is), check the preview, then import: clients, account owners, repeating returns and open work are set up in one go. Create the staff logins first, so account owners can be matched by name. Old invoices are not imported, because invoice numbers must have no gaps: write what is still owed in the Notes column. Real client data belongs in the project marked `live`, never in the test project.

| Role | Email | Password |
|---|---|---|
| Admin | sara.malik@demo.finapt.test | `FinApt-Demo-2026!` (or `DEMO_PASSWORD` in `.env.local`) |
| Head of department | hamza.qureshi@demo.finapt.test | same |
| Staff | priya.nair@demo.finapt.test | same |
| Staff | yousef.saleh@demo.finapt.test | same |
| Staff | daniel.brooks@demo.finapt.test | same |

The `.test` addresses can never receive email.

## 3. Commands

| Command | What it does |
|---|---|
| `npm run dev` | Runs the app locally |
| `npm run build` / `npm start` | Production build / run it |
| `npm run typecheck` · `npm run lint` | TypeScript and lint checks. Typecheck runs twice: the app with the strict settings, and the calculator engine (`lib/calculator/engine`, copied unchanged) with the calculator's own settings. |
| `npm test` | Unit tests (tax logic, money, dates), database tests (the real migrations run on an in-process Postgres, PGlite, to test every security rule) **and** the calculator's own 360 tests. Needs no Supabase. |
| `npm run test:calculator` | Only the calculator's own 360 tests (`tests/calculator`) |
| `npm run test:rls` | Security checks against your real Supabase project (needs `.env.local` and `npm run seed`) |
| `npm run test:e2e` | Browser tests. Run `npx playwright install chromium` once first. |
| `npm run test:cleanup` | Archives everything the browser tests made (see "Test data" below) |
| `npm run db:push` | Applies new migrations to Supabase |
| `npm run create-admin` | Creates the first Admin login from the terminal (refuses if an Admin already exists) |
| `npm run create-admin:check` | The same questions; checks the answers and creates nothing (doesn't read `.env.local`) |
| `npm run seed` / `npm run seed:reset` | Load / remove the demo data (the reset also removes `[TEST]` data; see section 2) |
| `npm run seed:reset:check` | Shows what the reset would remove, and changes nothing |
| `npm run project:check` | Shows whether the project in `.env.local` is marked test or live (section 1.3) |
| `npm run project:mark-test` / `project:mark-live` | Marks the project once as test (finapt-tax-test) or live. Browser tests, live security tests, seed and seed:reset only run on test |
| `npm run backup` | Saves everything (tables, logins, uploaded files) to a dated folder on your computer and checks that it can be restored. Only reads from Supabase (section 7, "Backups and restore") |
| `npm run backup:restore` | Puts such a copy into a new, **empty** Supabase project; refuses one in use |
| `npm run jobs:run` | Runs the daily job now (or `npm run jobs:run -- 2027-01-01` to run it as if it were that date). Needs `JOBS_DB_URL` (section 5). |
| `npm run assistant:index` | Reads the assistant's guide (`docs/assistant-guide`), the go-live checklist, the tax rules and the services into its search table. Run it after you change a guide file, a tax rule or a service (section 6) |
| `npm run assistant:check` | A short conversation with Claude about a made-up office, to see that `ASSISTANT_API_KEY` works and how it answers (section 6). Costs a few cents |
| `npm run test:bundle` | After `npm run build`: checks that no secret (service role key, database passwords, Resend key, cron secret) is in the files the browser downloads |
| `npm run legal:check` | Goes through section 5A rule by rule, the calculator's own numbers, and the brief's section 9 quality rules, and writes [docs/LEGAL_CHECK.md](docs/LEGAL_CHECK.md): rule, code, tests, pass/fail. Run it after `npm run test:e2e`, so the browser tests in section 9 come from that run |

CI (`.github/workflows/ci.yml`) runs all of these on every push. The second job starts a local Supabase in Docker.

### Test data

The browser tests (`npm run test:e2e`) run against your Supabase project, so they create real records. To keep the demo seed clean:

- **Everything a test makes is marked.** Clients are named `[TEST] …`, and the tasks, documents, contacts and notes a test adds always belong to a `[TEST]` client. Tests never change the demo clients.
- **It's archived when the run ends.** Playwright does this automatically, so the client list only ever shows the demo seed (and real clients). The app itself never deletes anything.
- **`npm run seed:reset` removes it for good,** together with the demo data (it is fake too, and usually belongs to demo logins).
- **What gets archived:** the `[TEST]` clients and their tasks, documents, contacts, notes, proposals, repeats and invoice records not raised yet. A tax invoice that a test raised can't be archived or changed (numbers never have gaps), so it stays until `npm run seed:reset` removes it.
- **Never run the browser tests against the live system** once real invoices are being issued: the payment test raises a real tax invoice number.
- **FinApt's address and TRN on the test project:** a tax invoice can't be raised without them. On a test project only, `npm run seed` and the browser tests fill in made-up ones (`Demo address (test project)…`, TRN `100000000000000`) where none is set; `npm run seed:reset` clears them again. Details an Admin entered are never replaced.
- **After an interrupted run,** clean up by hand:
  ```bash
  npm run test:cleanup
  ```
- Writing a new test? Create its client with `createTestClient()` from [e2e/test-data.ts](e2e/test-data.ts), or name new clients with `testName()`, so the cleanup finds them.

## 4. Emails

While `EMAIL_LIVE` is not exactly `true`, **no real email is ever sent**. The app says so wherever staff press a button that would send one, so they can save the PDF and send it themselves. Each email is still saved in the database (`email_outbox`), so it can't go out twice.

Client emails (document checklists, reminders, drafts for approval, proposals and invoices with their PDF attached) are written from the templates in Settings → Email templates.

To turn real emails on:

1. Verify FinApt's sending domain in Resend.
2. Put `RESEND_API_KEY` and `EMAIL_FROM` in the environment.
3. Set `EMAIL_LIVE=true`.

Then an email staff send (a document request, a proposal, an invoice) goes out straight away, and the daily job (06:00 Dubai) sends its own emails and anything still queued (attachments are read from the private bucket). Emails written while `EMAIL_LIVE` was off stay **held** and are never sent later by surprise.

> **Vercel plan:** the free Hobby plan only allows cron jobs that run once a day, and **refuses the whole deployment** if `vercel.json` has a more frequent one. So `vercel.json` only has the daily job. On the Pro plan you can add a backup email run every 15 minutes: add `{ "path": "/api/cron/send-emails", "schedule": "*/15 * * * *" }` to its `crons` list.

Supabase's own password-reset emails to staff are sent by Supabase, not by the app.

> **Vercel region: keep the app next to the database.** Every page reads the database several times, one read after another. `vercel.json` sets `"regions": ["bom1"]` (Mumbai) because the test Supabase project is in `ap-south-1` (Mumbai). Vercel's default is Washington (`iad1`): there each read crosses the world and back (about 220 ms), and pages took 1.5 to 2.5 seconds. If the live Supabase project is in another region, change `regions` to the Vercel region nearest to it (for example `fra1` for `eu-central-1`). Check it after a deploy: the `x-vercel-id` response header reads `<edge>::<function region>::…`.

## 5. Daily jobs

### The job's own database role (set up once)

The daily job doesn't use the database owner's password. It connects as **`finapt_jobs`**, a role created by the migrations that can only read and write what the job needs. It can't delete anything, can't read full Emirates ID or passport numbers, the audit log or login attempts, and can't change tax rules, settings, services or templates. The job refuses to run as any other role.

The migrations create the role without a login. To switch it on:

1. Make a long random password (for example 32+ characters from a password manager).
2. In Supabase → SQL Editor, run (with your password):
   ```sql
   alter role finapt_jobs with login password 'paste-the-long-password-here';
   ```
3. Build the connection string from your Session pooler address. Same host and port as `SUPABASE_DB_URL`, but the user is `finapt_jobs.<your-project-ref>`:
   ```
   postgresql://finapt_jobs.<project-ref>:<the-password>@aws-0-<region>.pooler.supabase.com:5432/postgres
   ```
4. Put it in `.env.local` as `JOBS_DB_URL` (for `npm run jobs:run`), and in Vercel → Project → Settings → Environment Variables (for the live job).
5. Test it: `npm run jobs:run`. It prints a table of jobs, or says which role it connected as if the string is wrong.

To change the password later, run step 2 again with a new one and update `JOBS_DB_URL` in both places.

### What runs, and when

Vercel Cron (`vercel.json`) calls `/api/cron/daily` at 02:00 UTC (06:00 in Dubai), protected by `CRON_SECRET` (at least 16 characters, sent as `Authorization: Bearer …`). It runs, in order:

1. **proposals:** marks proposals past their validity date as expired.
2. **invoices:** marks overdue invoices, reminds clients at 7, 14 and 30 days overdue, alerts the Head after 30 days, and adds the next retainer invoice.
3. **recurrences:** creates the next VAT and CT return tasks the day after a period ends (with the data-request email).
4. **reminders:** missing documents (client on day 3, 7 and 14, then "Not responding"), legal deadlines (staff 14 and 7 days before), no update, work past its expected time, deregistration follow-ups.
5. **renewals:** licence and retainer renewals.

A second cron calls `/api/cron/notifications` at 04:00 UTC (08:00 in Dubai), with the same `CRON_SECRET`. It runs **task_notices**: "Due soon" (due today or in the next 2 days) to the person who has the task, and "Overdue" to that person and whoever assigned it (and, for a missed legal deadline, the Head). It uses the task's finish-by date when there is one, otherwise the legal deadline, and the notice says which. Finished, filed and skipped work gets nothing. This replaced the old 1-day reminder and the daily job's own "overdue" notice, so nobody hears the same thing twice. Then it puts the notification emails people asked for into the demo outbox (below). It runs as `finapt_jobs` too, so online it needs `JOBS_DB_URL` on Vercel.

Each job writes one `job_runs` row per day, and every reminder, notice and email has a unique key, so running a job twice on the same day creates nothing new. The Admin can see the runs, and run both by hand, in Settings → Daily jobs.

> **Vercel Hobby:** both crons are once a day, so the free plan allows them, but Vercel may start a Hobby cron at any minute within its hour (08:00–08:59 in Dubai for the notices).

## 6. Notifications and the assistant

### Notifications

The bell shows what is new for you: work assigned ("New task assigned: …", or one "You've been assigned 12 tasks" for several at once, which opens your task list showing just those), legal deadlines 14 and 7 days away, "Due soon" and "Overdue" (above), client documents, approvals, proposals answered and tax rule changes. Nobody is told about work they gave themselves. The badge shows the unread count ("9+" above 9); the bell lists the newest 15, and "View all" opens the Notifications page with its filters (All, Unread, Assigned to me, Due soon, Overdue, …). It updates by itself (Supabase Realtime, with a refresh every 60 seconds if Realtime is down). Each person reads and marks only their own; only the server writes them.

Each person chooses per type, in Account → Notifications: Off or In the app. The database applies these choices, so no part of the app can skip them.

**Email (off by default):** each person can tick "Also email me my notifications". For now there is only a **demo email sender**: it saves the emails in the `demo_email_outbox` table, which the Admin reads in Settings → Notification emails. **Nothing is sent, whatever `EMAIL_LIVE` says.** A real sender (Microsoft 365) can be added later behind the same `EmailSender` interface (`lib/email/sender.ts`). Client emails (invoices, proposals, document requests) are separate and still follow `EMAIL_LIVE` (section 4).

### The assistant

The round face at the bottom right of every page opens a small chat. It greets each person by name. It finds and assigns work, creates a task, reminds a colleague, and explains how the app works; with Claude it also helps with anything else (a message, a translation, a word you don't know). **Each person has their own chats** and can start new ones, go back to old ones, or remove them from their list ("Your chats"). The Admin can read all chats in the log; the chat says so under the box where you type. **It uses no outside AI service until you add a key for Claude (below).**

- **It can do only what you can do.** It runs as the logged-in person through the same functions and database rules as the screens. Staff can't assign other people's work through it either.
- **Nothing changes without Confirm.** Every change is shown on a card first. Typing "yes" is not enough. Afterwards there is an Undo button.
- **It never** files, sends to clients, deletes, or changes tax rules or fees. It explains how to do it and links to the page.
- **It never makes things up.** Every explanation shows its source. Tax rules are read from Settings → Tax rules at that moment and shown word for word. If nothing fits, it says "I don't know – please ask the tax team."
- **The log:** Settings → Assistant log (Admin) has every question, what it understood and what was confirmed, with filters for "Didn't understand" and "Didn't know". The audit log and a task's History say "via the assistant".
- **On or off:** Settings → General → Assistant (Admin).

**The guide** is in [docs/assistant-guide](docs/assistant-guide): one file per page, in simple English. Edit the files, then run `npm run assistant:index`. While nothing is indexed, the app reads the files directly.

Without an AI model the assistant is simple: it understands set commands ("assign registration work to Priya", "what's overdue") and finds answers by their words. With **Claude** it is a real conversation: it remembers the chat, looks up tasks, clients, checklists, the guide and the tax rules, and answers in its own words. With a small model on your own computer it only understands more ways of saying the set commands.

### With Claude, through an API (works online too)

1. Make an account at [platform.claude.com](https://platform.claude.com). It is separate from a claude.ai account.
2. Under Billing, buy credit (the smallest amount is $5). Leave automatic top-up off: then it simply stops when the credit is used up.
3. Make a key on the [API keys](https://platform.claude.com/keys/api-keys) page and copy it. It is shown once. It works like a password: never put it in Git, an email or a chat.
4. **On your computer:** add `ASSISTANT_API_KEY=` and the key to `.env.local`. Run `npm run assistant:check`, then restart `npm run dev`.
5. **Online:** in Vercel → the project → Settings → Environment Variables, add `ASSISTANT_API_KEY` with the key, for Production. Then redeploy (Deployments → the latest one → Redeploy).

To switch it off, take the key out and redeploy. If Claude can't answer (no credit, down), the simple assistant answers and says so; the Admin also sees the reason.

**How the rules are kept:** Claude can only look things up and prepare a card (`lib/assistant/tools.ts`). Before an answer is shown, the app checks that every amount, percentage, date and number of days in it was really looked up, and that every link opens something in this app (`lib/assistant/check.ts`). Tax rules it uses are shown word for word under the answer.

- **What is sent to Anthropic:** the last messages of the chat, and what Claude looks up to answer: **client names, their tasks, stages, deadlines and checklists, colleagues' names and how much work they have**, titles of your notifications, the guide, the tax rules and the services. Long numbers (Emirates ID, TRN, phone) and email addresses are taken out of what people type first.
- **What is never sent:** files, contact details, TRNs, Emirates ID and passport numbers, comments, calculations, proposals and invoices.
- **What Anthropic does with it:** by default it doesn't train its models on it, and [normally deletes it within 30 days](https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data). FinApt management should agree to this first.
- **Nothing else changes:** the same Confirm cards, the same permissions, the same log. Tax rules are still shown word for word from Settings.

| `ASSISTANT_MODEL` | Price per million tokens (pieces of words), in / out | About 1,000 questions |
|---|---|---|
| `claude-opus-5-5` (the default, the best answers) | $4 / $20 | $15 to $50 |
| `claude-haiku-5-5` | $0.10 / $0.50 | about $1 |

The last column is our own estimate; the real use is on the Console's usage page. Prices: [platform.claude.com](https://platform.claude.com/docs/en/about-claude/pricing), checked 10 Dec 2026. With both a Claude key and `OLLAMA_URL`, Claude answers and Ollama only helps to find the right part of the guide.

### With a model on your own computer

Nothing leaves your computer. It also finds answers by meaning.

| Model | What for | Download | Needs |
|---|---|---|---|
| `qwen3.5:4b` (the default) | understanding sentences | about 3.3 GB | a computer with 16 GB of memory (about 8 GB free). No graphics card needed |
| `qwen3.5:9b` | the same, a little better | about 6.6 GB | 32 GB of memory, or a graphics card with 8 GB or more |
| `nomic-embed-text` | finding the right part of the guide | about 0.3 GB | very little |

To try it on Windows:

1. Download and run the installer from [ollama.com/download](https://ollama.com/download). Ollama then runs in the background (a small icon near the clock).
2. In PowerShell:
   ```powershell
   ollama pull qwen3.5:4b
   ollama pull nomic-embed-text
   ```
3. Add this line to `.env.local`:
   ```
   OLLAMA_URL=http://127.0.0.1:11434
   ```
4. Run `npm run assistant:index`, then restart `npm run dev`. Ask something in your own words; Settings → Assistant log then shows "with the AI model".

Without a graphics card an answer can take several seconds. The first one is the slowest, because the model has to load.

**The site on Vercel can't reach a model on your own computer.** There, use Claude (above) or no model. To use your own one in the live app, run the app and Ollama on the same FinApt server or private network. Never open Ollama's port to the internet: it has no password.

## 7. How the data is protected

- **Database rules.** Row Level Security is on for every table, and roles are enforced in the database as well as the screens. Read the policies in one file: [supabase/migrations/20261121000600_triggers_rls.sql](supabase/migrations/20261121000600_triggers_rls.sql).
- **Nothing is deleted, with one exception.** Records are archived instead. Issued invoices are read-only; corrections use a credit note. The exception: the Admin can delete a client added by mistake, with what is attached to it, but only while it has no tax records (no invoice issued, payment, filed return, finished work, approved calculation or sent proposal). The database decides, in `delete_clients()` ([20261215000100_delete_clients.sql](supabase/migrations/20261215000100_delete_clients.sql)); a plain delete is still refused for everyone, and the History keeps who deleted what.
- **The audit log can't be changed.** Database triggers write it, so no screen or API call can skip it. Nobody can edit, delete, empty (TRUNCATE) or add to it by hand, not even with the service role key ([20261126000100_audit_log_lockdown.sql](supabase/migrations/20261126000100_audit_log_lockdown.sql)).
- **Keys and roles.** The service role key is server-only, and you can't get it without a check ([lib/supabase/admin.ts](lib/supabase/admin.ts)). The daily job runs as the limited `finapt_jobs` role, never as the database owner ([20261126000200_jobs_role.sql](supabase/migrations/20261126000200_jobs_role.sql)).
- **Identity numbers.** Emirates ID and passport numbers sit in a separate, locked table. Lists show them masked (`784-****-****-12`), and every time someone opens the full number it is logged.
- **Documents.** Client documents live in a **private** storage bucket and open only through links that expire after 10 minutes.
- **Logins.** Login is rate-limited (5 failed tries per 15 minutes), passwords need at least 8 characters, idle sessions end after 8 hours, and two-step login is offered to the Admin and the Head.
- **Calculators.** The CT & VAT calculator (moved in from `calculator/`) only suggests; staff decide.
  - Every change from its suggestion (a category, an input VAT treatment, a repeated invoice counted, a figure typed by hand) needs a reason, or Save is refused. The database refuses it too.
  - Each Save is a new version, worked out again on the server from the saved workspace (the browser's own figures are never trusted). Every version and line is in the audit log.
  - "Send for review" → the reviewer approves it, or sends it back with a comment. The reviewer can't be the preparer, and can't approve while a question or a HIGH/MEDIUM flag is open.
  - An approved version is read-only; a change saves a new version, which needs approving again. A CT or VAT return can't be marked Filed until its latest calculation is approved (the approval is the reviewer's sign-off).
  - Its tax figures come from `tax_rules`, in the version in force for the period (penalties: on the day the return would be late). `lib/calculator/engine/settings.ts` is only the fallback the calculator's tests use, and a test checks it equals the seeded rules.
  - Two calculators, one engine: corporate tax (`/calculator/ct`: profile, accounts, computation) and VAT (`/calculator/vat`: return period, VAT return, VAT checks); `/calculator` lets you choose. A task's calculator is the one for its return. `lib/calculator/kinds.ts` says what each one shows.
  - Files added in a task's calculator are kept with the client's documents (private bucket). The quick calculators save nothing until "Save to a client".
  - The client record is changed only when staff click "Save to client record" and tick what to save.
- **Whole-schema check.** `tests/db/security-sweep.test.ts` fails if any table lacks Row Level Security, an audit trigger or a no-delete trigger, or if anonymous visitors can read a table or call a function.
- **Errors.** No blank screens: every page has a plain error message. Errors are logged on the server, and sent to Sentry too when `SENTRY_DSN` is set (message, stack and non-personal context only).

### Backups and restore

- **Point-in-time recovery** needs a paid Supabase plan plus the PITR add-on (Project Settings → Add-ons).
- **To restore:** go to Database → Backups → Point in time, pick the moment just before the problem, and restore. If you can, restore into a new project first, check it, then switch over.
- **Your own copy (free, also on the free Supabase plan, which makes no backups itself):** `npm run backup`. It saves all tables, the staff logins and all uploaded files to a dated folder in `Documents\FinApt backups`, and then does a practice restore in the computer's memory to prove the copy works. It only reads from Supabase. Supabase's own backups never include uploaded files, so keep doing this on a paid plan too.
  - Run it every working day: everything entered since the last copy is lost if something goes wrong. The files an earlier copy already has aren't downloaded again.
  - The folder holds full identity numbers, client documents and scrambled passwords. Keep it private, never in a Git folder (the command refuses that), and keep a second copy somewhere else, e.g. a USB disk locked in the office. To use another folder, set `FINAPT_BACKUP_DIR` in `.env.local`.
- **To restore your own copy** (it only goes into a new, empty project, so it can't overwrite anything):
  1. Create a new Supabase project and put its keys in `.env.restore.local` (the same names as in `.env.local`).
  2. In PowerShell: `$env:FINAPT_ENV_FILE = ".env.restore.local"`, then `npm run db:push`.
  3. `npm run backup:restore`, choose the copy, and type the project ref. Every table is compared with the copy before it's kept.
  4. `Remove-Item Env:FINAPT_ENV_FILE`. Give `finapt_jobs` a password again (section 5), set the Auth settings as in section 1, put the new keys on Vercel and redeploy. Staff log in with the same passwords; two-step login has to be set up again.
- **Retention:** records are never deleted automatically. CT records must be kept 7 years, and longer while a refund or audit is open.

## 8. Questions for FinApt management

Everything that must happen before real clients go in (tax team, management and technical) is in [GO_LIVE_CHECKLIST.md](GO_LIVE_CHECKLIST.md).

1. **Hosting region.** Where may client data (Emirates IDs, passports, financials) be stored? This decides the Supabase project region. The development project holds only fake data.
2. **Backups.** Should production use the paid Supabase plan with point-in-time recovery?
3. **Settings only FinApt can fill in:** FinApt's address and TRN (printed on every tax invoice: no invoice can be raised until both are in Settings → General), the minimum fee that needs approval, invoice payment days, proposal validity, and the default fee and wording per service.

## 9. Where things are

```
app/                 pages (app/(app)/... = logged-in area)
components/          UI pieces (ui/, shell/, settings/, history/, auth/)
lib/tax-rules/       ALL tax logic: pure functions with unit tests (dates, deadlines, rules, CT, VAT, penalties, e-invoicing)
lib/calculator/      the CT & VAT calculator: engine/ (copied unchanged from calculator/, plus three marked
                     "FinApt change" hooks for tax_rules), and the app's glue: rules from tax_rules, reasons,
                     versions, working papers
components/calculator/  the calculator's screens ('use client'), with its stylesheet scoped under .calc
lib/jobs/            the daily job (planners are pure; the runner writes to the database)
lib/team/            workload, approvals, assigning work and the monthly report
lib/notifications/   what people hear about, and how
lib/assistant/       our own assistant: commands, matching, the guide, the optional AI model (Claude or local)
docs/assistant-guide/  what the assistant explains: one file per page, yours to edit
lib/                 money (fils), masking, permissions, emails, PDFs, Supabase clients
supabase/migrations/ database: tables, security rules, reference data (services, checklists, tax rules)
scripts/             seed, seed:reset, create-admin, db:push, jobs:run, legal:check
tests/unit, tests/db, tests/rls, tests/legal, e2e/   tests
tests/calculator/    the calculator's own tests and fixtures (360 tests), brought in unchanged except for paths
docs/                the brief, LEGAL_CHECK.md, design/ (the approved dashboard design), and FinApt's source documents (git-ignored)
```

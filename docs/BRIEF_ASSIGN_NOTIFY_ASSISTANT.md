# Brief: assigning work, notifications, assistant (10 Dec 2026)

The user's own prompts, copied word for word. Part C was replaced the same day: the version below is the one to build.

**Build in 3 parts, in this order. Stop after each part, give a short report and wait before starting the next.**
First check what already exists (Team panel reassignment, updates feed, reminders) and reuse it instead of building it twice.

## PART A – Assign work at any time (head of department and admin)
- An "Assign" / "Reassign" button on every task, on the client page, in the task list and in the Team panel.
- Bulk assign: tick several tasks → assign to one person.
- Assign by type: e.g. "all open Registration tasks" → one person.
- Options: due date, priority, note to the person.
- Show each person's current workload (open, due this week, overdue) next to their name before assigning, and warn if they already have a lot overdue.
- Every assignment is logged in the history (who, to whom, when, note) and the person gets a notification.
- Staff cannot assign other people's work. Enforce this in the database (RLS), not just by hiding buttons.

## PART B – Notifications
- A bell icon in the top bar with an unread count.
- Click it to open a panel: newest first, unread in bold, "Mark all as read", and clicking one opens the task or client.
- A full Notifications page with filters: All / Unread / Assigned to me / Deadlines / Client replies / Approvals / System.
- Notify on: work assigned to me, a deadline in 14/7/1 days, overdue, a client document received, waiting for my approval, a proposal accepted or rejected, a rule changed, an import finished.
- Settings per user: turn each type on/off, and in-app only or also email (daily summary or instant).
- Real-time updates (Supabase realtime) so new ones appear without refreshing.
- Head of department gets the overdue and escalation notifications for the whole team.

## PART C – Our own assistant chatbot, no external AI service

No Claude API, OpenAI or any outside AI. All data stays on our server. Build it in 2 layers so it works even before the AI model is set up.

### LAYER 1 – Command bot (no AI, build first)
- Side panel on every page. Typed commands + quick-action buttons ("Assign work", "What's overdue", "Find client", "How do I…").
- Pattern matching for common commands, e.g.
  "assign <type/task/client> to <person>", "what's overdue (this week)", "show <client>", "remind <person> about <task>", "create <service> task for <client>".
- Fuzzy matching for names (Sadaf / sadaf / Sadf) and clients, but ALWAYS ask when there's more than one match or anything is missing.
- If it doesn't understand: "I didn't understand. Did you mean: [Assign work] [Find a task] [Help with this page]?" Never guess.

### LAYER 2 – Local AI model (add after Layer 1 works)
- Use Ollama with a small open-source model (pick the best current one that runs on an ordinary office server; tell me the RAM/GPU needed).
- The model's only jobs: understand free-form questions and turn them into one of our tool calls, and answer "how do I…" questions from our guide.
- Make the model address a setting (OLLAMA_URL in .env.local). If it's off or unreachable, fall back to Layer 1 automatically.

### KNOWLEDGE BASE ("the bot studies everything")
- Create docs/assistant-guide/ with one Markdown file per page of the admin panel (Dashboard, My Work, Calendar, Clients, each Service, Proposals, Payments, Team, Settings, Notifications, Import). Write them in simple English: what the page is for, step-by-step how to do each thing, common mistakes. I will edit these files.
- Also index: tax_rules (with source and status), the services list with stages and deadlines, GO_LIVE_CHECKLIST.md.
- Search: store chunks + embeddings in Supabase (pgvector), with embeddings made by a local Ollama embedding model. Add a script "npm run assistant:index" that re-reads everything when I change the guide.
- Every answer shows "Source: <guide page / rule>" so staff can check it. If nothing relevant is found: "I don't know – please ask the tax team." Never make up tax rules, numbers or deadlines.

### ACTIONS + SAFETY
- Tools: search_tasks, search_clients, list_staff, get_workload, assign_tasks, create_task, send_internal_reminder, get_notifications, explain_page.
- Asks before acting when anything is unclear, and shows the matching tasks as a numbered list to choose from. Example: "Assign the registration work to Sadaf" → "I found 3 open registration tasks: 1) CT Registration – Falcon Tech (due 15 Dec) 2) VAT Registration – Falcon Tech (due 20 Dec) 3) CT Registration – Rose Garden (due 9 Jan). Which ones should go to Sadaf? All, or pick numbers. Should I add a due date or a note?" If there are two people with similar names, two clients that match, or no due date given, it asks.
- Confirm / Cancel card before ANY change; nothing changes without Confirm.
- Runs as the logged-in user through the same server actions and RLS. No admin key, no extra permissions.
- Never files, sends to clients, deletes, or changes tax rules or fees. Explains how to do it and links to the page instead.
- Logged as "done via assistant by <user>" and can be undone.
- Keeps an assistant log (question, what it understood, action, confirmed or not) so I can see where it fails and improve the guide or patterns. Add an admin page "Assistant log" with a filter for "didn't understand".

Tests: pattern commands, unclear requests make it ask, nothing changes without Confirm, staff can't do more through the bot than by hand, fallback works when Ollama is off, and the answer says "I don't know" when the guide has nothing.
Demo data only, test project only. Run all tests, typecheck and lint, then give me a short report plus how to install Ollama on Windows to try it locally.

### Kept from the first version of Part C (still wanted unless the user says otherwise)
- It knows which page the user is on; simple English.
- Keep a short chat history per user, with a "Clear chat" button.
- A setting "Assistant on/off" (admin only).

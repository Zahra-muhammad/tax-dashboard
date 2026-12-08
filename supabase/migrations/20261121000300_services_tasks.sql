-- =============================================================================
-- Services, trackers, deadline rules and tasks
-- =============================================================================

-- A tracker is the list of stages a piece of work moves through.
create table public.tracker_types (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z_]+$'),
  name text not null,
  stages text[] not null check (cardinality(stages) >= 2),
  expected_days integer check (expected_days > 0),        -- e.g. ~120 for deregistration
  warn_day integer check (warn_day > 0),                   -- e.g. TP benchmarking: warn on day 5
  escalate_day integer check (escalate_day > 0),           -- ... escalate on day 7
  follow_up_every_days integer check (follow_up_every_days > 0), -- deregistration: every 14 days while With FTA
  follow_up_stage text,                                    -- ... the stage that follow-ups apply to
  expected_time_note text,                                 -- e.g. 'CT: start 4 months before deadline'
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  check (follow_up_stage is null or follow_up_stage = any (stages))
);

create table public.services (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,                 -- e.g. CT-1.4
  tax text not null check (tax in ('CT', 'VAT', 'TP', 'P2', 'EINV')),
  name text not null,                        -- full name, from Tax_Services_Details.docx
  short_name text not null,                  -- compact name for lists
  tracker_type_id uuid not null references public.tracker_types (id),
  default_fee_fils bigint check (default_fee_fils >= 0),   -- set by Admin in Settings
  scope_text text,
  assumptions_text text,
  exclusions_text text,
  is_recurring boolean not null default false,
  -- yearly (CT return) or per_vat_period (VAT return: the client's own monthly/quarterly periods)
  recurrence_frequency text check (recurrence_frequency in ('monthly', 'quarterly', 'yearly', 'per_vat_period')),
  -- Return trackers: when work should start. CT return: 4 months before the deadline.
  start_months_before_deadline integer check (start_months_before_deadline >= 0),
  enabled boolean not null default true,
  on_hold_reason text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  check ((is_recurring and recurrence_frequency is not null) or (not is_recurring and recurrence_frequency is null))
);
create index services_tax_idx on public.services (tax, sort_order);

-- Required documents and client information per service (seeded from Tax_Services_Details.docx).
create table public.service_checklist_items (
  id uuid primary key default gen_random_uuid(),
  service_id uuid not null references public.services (id),
  kind text not null check (kind in ('document', 'information')),
  label text not null check (length(trim(label)) > 0),
  required boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);
create index service_checklist_items_service_idx on public.service_checklist_items (service_id, sort_order);

-- How a service's legal deadline is worked out. The NUMBER (e.g. 9 months)
-- always comes from tax_rules (tax_rule_key), in the version in force on the
-- relevant date, so there is only one place where law numbers live.
create table public.deadline_rules (
  id uuid primary key default gen_random_uuid(),
  service_id uuid not null references public.services (id),
  description text not null,
  rule_type text not null check (rule_type in (
    'months_after_year_end', 'days_after_period_end', 'days_after_event',
    'business_days_after_event', 'months_after_event', 'fixed_date', 'manual')),
  tax_rule_key text,                -- e.g. 'ct.return.months_after_period_end'
  event_label text,                 -- what the event is, e.g. 'Date of the FTA decision'
  confirmed_by_tax_team boolean not null default false,
  confirmed_by uuid references public.profiles (id),
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  check ((rule_type = 'manual') = (tax_rule_key is null))
);
create index deadline_rules_service_idx on public.deadline_rules (service_id);

-- Only the Head of department confirms deadline rules; Admin edits them.
create or replace function public.guard_deadline_rule_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user = 'authenticated' then
    if public.is_head() then
      if new.service_id is distinct from old.service_id
         or new.description is distinct from old.description
         or new.rule_type is distinct from old.rule_type
         or new.tax_rule_key is distinct from old.tax_rule_key
         or new.event_label is distinct from old.event_label
         or new.archived_at is distinct from old.archived_at then
        raise exception 'The Head of department can only confirm deadline rules.' using errcode = '42501';
      end if;
      if new.confirmed_by_tax_team and not old.confirmed_by_tax_team then
        new.confirmed_by := auth.uid();
        new.confirmed_at := now();
      elsif not new.confirmed_by_tax_team then
        new.confirmed_by := null;
        new.confirmed_at := null;
      end if;
    elsif public.is_admin() then
      if new.confirmed_by_tax_team is distinct from old.confirmed_by_tax_team
         or new.confirmed_by is distinct from old.confirmed_by
         or new.confirmed_at is distinct from old.confirmed_at then
        raise exception 'Only the Head of department confirms deadline rules.' using errcode = '42501';
      end if;
      -- any change by an Admin needs a fresh confirmation
      if new.rule_type is distinct from old.rule_type or new.tax_rule_key is distinct from old.tax_rule_key then
        new.confirmed_by_tax_team := false;
        new.confirmed_by := null;
        new.confirmed_at := null;
      end if;
    end if;
  end if;
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- Repeating work set up once per client (e.g. quarterly VAT returns)
-- -----------------------------------------------------------------------------
create table public.recurrences (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id),
  service_id uuid not null references public.services (id),
  frequency text not null check (frequency in ('monthly', 'quarterly', 'yearly', 'every_14_days')),
  anchor_date date not null,        -- the end of the first period (or the first follow-up date)
  next_run date not null,           -- the date the daily job should create the next task
  active boolean not null default true,
  stopped_reason text,
  stopped_by uuid references public.profiles (id),
  stopped_at timestamptz,
  created_by uuid default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  check (active or length(trim(coalesce(stopped_reason, ''))) > 0)
);
create unique index recurrences_one_active on public.recurrences (client_id, service_id) where active and archived_at is null;
create index recurrences_next_run_idx on public.recurrences (next_run) where active;

-- -----------------------------------------------------------------------------
-- Tasks: one piece of work for one client and one service (and one period).
-- -----------------------------------------------------------------------------
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id),
  service_id uuid not null references public.services (id),
  period_label text,                -- e.g. 'FY 2025', 'Q3 2026'
  period_start date,
  period_end date,
  event_date date,                  -- the event an event-based deadline counts from (e.g. FTA decision date)
  stage text not null,
  status text not null default 'open'
    check (status in ('open', 'waiting_on_client', 'with_fta', 'done', 'closed', 'skipped')),
  assignee_id uuid references public.profiles (id),
  reviewer_id uuid references public.profiles (id),
  legal_deadline date,
  legal_deadline_source text not null default 'none' check (legal_deadline_source in ('rule', 'manual', 'none')),
  legal_deadline_rule_key text,     -- which tax rule produced it (for the "not confirmed" tag)
  expected_end date,
  started_at date not null default public.dubai_today(),
  last_update_at timestamptz not null default now(),
  skip_reason text,
  fta_reference text,
  fta_query_reply_by date,
  recurrence_id uuid references public.recurrences (id),
  notes text,
  hold_until_paid boolean not null default false,
  filed_at timestamptz,
  reviewer_signed_off_by uuid references public.profiles (id),
  reviewer_signed_off_at timestamptz,
  closed_at timestamptz,
  created_by uuid default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  check (period_end is null or period_start is null or period_end >= period_start),
  check (status <> 'skipped' or length(trim(coalesce(skip_reason, ''))) > 0),
  check (legal_deadline_source <> 'none' or legal_deadline is null),
  check (legal_deadline_source <> 'rule' or legal_deadline_rule_key is not null)
);
create index tasks_client_idx on public.tasks (client_id);
create index tasks_assignee_idx on public.tasks (assignee_id) where archived_at is null;
create index tasks_service_idx on public.tasks (service_id);
create index tasks_deadline_idx on public.tasks (legal_deadline) where archived_at is null;
-- the daily job can never create the same period twice for a repeat
create unique index tasks_recurrence_period_key on public.tasks (recurrence_id, period_start)
  where recurrence_id is not null and archived_at is null;

alter table public.client_documents
  add constraint client_documents_task_fk foreign key (task_id) references public.tasks (id);
alter table public.communications
  add constraint communications_task_fk foreign key (task_id) references public.tasks (id);

-- Work can't be created for a service that is switched off (e.g. Pillar Two, on hold).
create or replace function public.guard_service_enabled()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from public.services s where s.id = new.service_id and s.enabled and s.archived_at is null) then
    raise exception 'This service is switched off or on hold, so no work can be created for it.'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

-- A task's stage must be one of its tracker's stages.
create or replace function public.guard_task_stage()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_stages text[];
begin
  select t.stages into v_stages
  from public.services s
  join public.tracker_types t on t.id = s.tracker_type_id
  where s.id = new.service_id;

  if not (new.stage = any (v_stages)) then
    raise exception 'Stage "%" is not a stage of this service''s tracker.', new.stage using errcode = '23514';
  end if;
  return new;
end;
$$;

-- Staff work on their own tasks and cannot reassign work.
create or replace function public.guard_task_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user = 'authenticated' and not public.is_head_or_admin() then
    if tg_op = 'INSERT' then
      if new.assignee_id is not null and new.assignee_id <> auth.uid() then
        raise exception 'Only the Head of department or an Admin can assign work to someone else.' using errcode = '42501';
      end if;
    else
      if new.assignee_id is distinct from old.assignee_id or new.reviewer_id is distinct from old.reviewer_id then
        raise exception 'Only the Head of department or an Admin can reassign work.' using errcode = '42501';
      end if;
    end if;
  end if;
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
create table public.task_checklist (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id),
  checklist_item_id uuid references public.service_checklist_items (id),
  kind text not null default 'document' check (kind in ('document', 'information')),
  label text not null check (length(trim(label)) > 0),
  required boolean not null default true,
  received boolean not null default false,
  received_at timestamptz,
  document_id uuid references public.client_documents (id),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  check (not received or received_at is not null)
);
create index task_checklist_task_idx on public.task_checklist (task_id, sort_order);

create table public.task_comments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id),
  user_id uuid not null default auth.uid() references public.profiles (id),
  body text not null check (length(trim(body)) > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);
create index task_comments_task_idx on public.task_comments (task_id, created_at);

-- -----------------------------------------------------------------------------
-- Reminders. dedupe_key makes sure the same reminder is never sent twice.
-- -----------------------------------------------------------------------------
create table public.reminders (
  id uuid primary key default gen_random_uuid(),
  task_id uuid references public.tasks (id),
  client_id uuid references public.clients (id),
  invoice_id uuid,                   -- foreign key added in the money migration
  audience text not null check (audience in ('client', 'staff', 'head')),
  kind text not null,
  scheduled_for date not null,
  sent_at timestamptz,
  dedupe_key text not null unique,
  email_outbox_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  check (task_id is not null or client_id is not null or invoice_id is not null)
);

-- -----------------------------------------------------------------------------
-- Updates feed. user_id null = for everyone.
-- -----------------------------------------------------------------------------
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles (id),
  kind text not null,
  title text not null,
  body text,
  link text,
  read_at timestamptz,              -- used for personal notifications
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);

-- Read state for notifications sent to everyone.
create table public.notification_reads (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid not null references public.notifications (id),
  user_id uuid not null default auth.uid() references public.profiles (id),
  read_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  unique (notification_id, user_id)
);

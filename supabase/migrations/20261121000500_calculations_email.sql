-- =============================================================================
-- Calculators (CT / VAT) and emails
-- =============================================================================

create table public.calculations (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id),
  type text not null check (type in ('ct', 'vat')),
  input_file_path text,
  elections jsonb not null default '{}'::jsonb,   -- e.g. {"sbr": true}
  result_json jsonb,
  status text not null default 'draft' check (status in ('draft', 'in_review', 'approved')),
  prepared_by uuid default auth.uid() references public.profiles (id),
  reviewed_by uuid references public.profiles (id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  check (status <> 'approved' or (reviewed_by is not null and reviewed_at is not null)),
  -- the reviewer must be a different person from the preparer
  check (reviewed_by is null or reviewed_by is distinct from prepared_by)
);
create index calculations_task_idx on public.calculations (task_id);

create table public.calculation_lines (
  id uuid primary key default gen_random_uuid(),
  calculation_id uuid not null references public.calculations (id),
  account text,
  label text not null,
  amount_fils bigint not null,       -- trial balance lines can be negative (credits)
  suggested_treatment text,
  final_treatment text,
  source text not null default 'auto' check (source in ('auto', 'manual')),
  edited_by uuid references public.profiles (id),
  edit_reason text,
  excluded boolean not null default false,
  reviewer_approved_by uuid references public.profiles (id),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  -- staff stay in control, but every change from the suggestion needs a reason
  check (
    (source = 'auto' and final_treatment is not distinct from suggested_treatment and not excluded)
    or length(trim(coalesce(edit_reason, ''))) > 0
  )
);
create index calculation_lines_calc_idx on public.calculation_lines (calculation_id, sort_order);

-- An approved calculation (and its lines) is read-only. Corrections = a new calculation.
create or replace function public.guard_calculation_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and old.status = 'approved' then
    raise exception 'An approved calculation is read-only. Start a new calculation to correct it.' using errcode = '42501';
  end if;
  return new;
end;
$$;

create or replace function public.guard_calculation_line_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.calculations c
    where c.id = coalesce(new.calculation_id, old.calculation_id) and c.status = 'approved'
  ) then
    raise exception 'An approved calculation is read-only. Start a new calculation to correct it.' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- Email templates (editable by Admin) and the outbox.
-- While EMAIL_LIVE is not "true", nothing is sent: emails are saved here with
-- status 'held' and shown on the Outbox page.
-- -----------------------------------------------------------------------------
create table public.email_templates (
  id uuid primary key default gen_random_uuid(),
  key text not null unique check (key ~ '^[a-z0-9_]+$'),
  name text not null,
  subject text not null,
  body_html text not null,
  placeholders text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);

create table public.email_outbox (
  id uuid primary key default gen_random_uuid(),
  to_addresses text[] not null check (cardinality(to_addresses) > 0),
  cc_addresses text[] not null default '{}',
  subject text not null,
  html text not null,
  template_key text,
  client_id uuid references public.clients (id),
  task_id uuid references public.tasks (id),
  proposal_id uuid references public.proposals (id),
  invoice_id uuid references public.invoices (id),
  status text not null default 'held' check (status in ('held', 'queued', 'sent', 'failed')),
  error text,
  dedupe_key text unique,
  created_by uuid default auth.uid() references public.profiles (id),
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);
create index email_outbox_created_idx on public.email_outbox (created_at desc);

alter table public.reminders
  add constraint reminders_outbox_fk foreign key (email_outbox_id) references public.email_outbox (id);

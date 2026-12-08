-- =============================================================================
-- Proposals, bundles, invoices, credit notes, payments, e-invoicing engagements
-- All money is bigint FILS (1 AED = 100 fils). Rates are basis points (500 = 5%).
-- VAT is worked out once per document on the total before VAT and rounded
-- half-up to the fils: vat = (amount * rate_bp + 5000) / 10000 (integer maths).
-- =============================================================================

create or replace function public.vat_half_up(p_amount_fils bigint, p_rate_bp integer)
returns bigint
language sql
immutable
set search_path = ''
as $$
  -- amounts are never negative here (check constraints), so +5000 then
  -- integer division is exactly "round half up" to the nearest fils
  select (p_amount_fils * p_rate_bp + 5000) / 10000
$$;

-- -----------------------------------------------------------------------------
create table public.proposals (
  id uuid primary key default gen_random_uuid(),
  ref_no text not null unique,                 -- FA-TAX-YYYY-NNNN, set by the database
  client_id uuid not null references public.clients (id),
  status text not null default 'draft'
    check (status in ('draft', 'pending_approval', 'sent', 'accepted', 'rejected', 'expired')),
  payment_term text not null
    check (payment_term in ('advance_100', 'on_submission', 'on_completion', 'split_50_50', 'retainer')),
  retainer_frequency text check (retainer_frequency in ('monthly', 'quarterly')),
  valid_until date,
  vat_rate_bp integer not null check (vat_rate_bp >= 0),
  subtotal_fils bigint not null default 0 check (subtotal_fils >= 0),
  vat_fils bigint not null default 0 check (vat_fils >= 0),
  total_fils bigint not null default 0 check (total_fils >= 0),
  body_overrides jsonb not null default '{}'::jsonb,   -- sentences staff edited before sending
  needs_approval boolean not null default false,
  sent_at timestamptz,
  accepted_at timestamptz,
  rejected_at timestamptz,
  renewed_from_id uuid references public.proposals (id),
  approved_by uuid references public.profiles (id),
  approved_at timestamptz,
  notes text,
  created_by uuid default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  check (total_fils = subtotal_fils + vat_fils),
  check (vat_fils = public.vat_half_up(subtotal_fils, vat_rate_bp)),
  check ((payment_term = 'retainer') = (retainer_frequency is not null)),
  check (ref_no ~ '^FA-TAX-[0-9]{4}-[0-9]{4,}$')
);
create index proposals_client_idx on public.proposals (client_id);
create index proposals_status_idx on public.proposals (status);

-- Proposal reference numbers come from the database, never from the browser.
create or replace function public.assign_proposal_ref()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_year integer := extract(year from public.dubai_today())::integer;
begin
  new.ref_no := 'FA-TAX-' || v_year || '-' || lpad(public.next_document_number('proposal', v_year)::text, 4, '0');
  return new;
end;
$$;

create or replace function public.guard_proposal_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.ref_no is distinct from old.ref_no then
    raise exception 'A proposal reference number never changes.' using errcode = '42501';
  end if;
  if current_user = 'authenticated' and not public.is_head_or_admin() then
    if new.approved_by is distinct from old.approved_by or new.approved_at is distinct from old.approved_at then
      raise exception 'Only the Head of department can approve proposals.' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

create table public.proposal_lines (
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid not null references public.proposals (id),
  service_id uuid not null references public.services (id),
  description text not null,
  quantity integer not null check (quantity > 0),       -- e.g. 4 quarterly VAT returns
  unit_fee_fils bigint not null check (unit_fee_fils >= 0),
  line_total_fils bigint not null check (line_total_fils >= 0),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  check (line_total_fils = quantity * unit_fee_fils)
);
create index proposal_lines_proposal_idx on public.proposal_lines (proposal_id, sort_order);

-- Keep the proposal's subtotal, VAT and total in step with its lines.
create or replace function public.recalc_proposal_totals()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := coalesce(new.proposal_id, old.proposal_id);
  v_subtotal bigint;
begin
  select coalesce(sum(line_total_fils), 0) into v_subtotal
  from public.proposal_lines
  where proposal_id = v_id and archived_at is null;

  update public.proposals p
  set subtotal_fils = v_subtotal,
      vat_fils = public.vat_half_up(v_subtotal, p.vat_rate_bp),
      total_fils = v_subtotal + public.vat_half_up(v_subtotal, p.vat_rate_bp)
  where p.id = v_id;
  return null;
end;
$$;

-- Lines can only change while the proposal is still a draft (or waiting for approval).
create or replace function public.guard_proposal_line_write()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status text;
begin
  select status into v_status from public.proposals where id = coalesce(new.proposal_id, old.proposal_id);
  if v_status not in ('draft', 'pending_approval') then
    raise exception 'A proposal''s services and fees can''t change after it has been sent.' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- Bundles: common packages, e.g. "CT return + 4 VAT returns"
-- -----------------------------------------------------------------------------
create table public.bundles (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  description text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);

create table public.bundle_items (
  id uuid primary key default gen_random_uuid(),
  bundle_id uuid not null references public.bundles (id),
  service_id uuid not null references public.services (id),
  quantity integer not null default 1 check (quantity > 0),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  unique (bundle_id, service_id)
);

-- -----------------------------------------------------------------------------
-- Invoices: FinApt's own UAE tax invoices.
-- A row starts as 'to_raise' (no number yet). When it is issued it gets the
-- next number with no gaps, and from then on it is read-only: a mistake is
-- fixed with a credit note, never by editing.
-- -----------------------------------------------------------------------------
create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  invoice_no text unique,
  proposal_id uuid references public.proposals (id),
  task_id uuid references public.tasks (id),
  client_id uuid not null references public.clients (id),
  description text not null,
  -- what makes "Raise invoice" appear (from the proposal's payment term)
  trigger_event text not null default 'manual'
    check (trigger_event in ('acceptance', 'filed', 'closed', 'draft_sent', 'retainer', 'manual')),
  raise_from date,                  -- the date "Raise invoice" appears
  date_of_supply date,
  vat_rate_bp integer not null check (vat_rate_bp >= 0),
  amount_fils bigint not null check (amount_fils >= 0),
  vat_fils bigint not null check (vat_fils >= 0),
  total_fils bigint not null check (total_fils >= 0),
  issued_at date,
  due_at date,
  -- TODO(e-invoicing): when FinApt's own e-invoicing date arrives, issued
  -- invoices must also be sent to an Accredited Service Provider (ASP).
  -- This status will track that. The ASP connection is not built yet.
  einvoice_status text not null default 'not_applicable'
    check (einvoice_status in ('not_applicable', 'pending', 'submitted', 'accepted', 'rejected')),
  status text not null default 'to_raise'
    check (status in ('to_raise', 'raised', 'partly_paid', 'received', 'overdue', 'no_charge')),
  no_charge_reason text,
  created_by uuid default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  check (total_fils = amount_fils + vat_fils),
  check (vat_fils = public.vat_half_up(amount_fils, vat_rate_bp)),
  check (status <> 'no_charge' or length(trim(coalesce(no_charge_reason, ''))) > 0),
  check ((status in ('to_raise', 'no_charge')) = (issued_at is null)),
  check (issued_at is null or (invoice_no is not null and date_of_supply is not null and due_at is not null)),
  check (due_at is null or issued_at is null or due_at >= issued_at)
);
create index invoices_client_idx on public.invoices (client_id);
create index invoices_status_idx on public.invoices (status);

create or replace function public.guard_invoice_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_year integer;
begin
  if tg_op = 'UPDATE' and old.issued_at is not null then
    -- an issued tax invoice is read-only; only its payment and e-invoicing status move on
    if new.invoice_no is distinct from old.invoice_no
       or new.client_id is distinct from old.client_id
       or new.proposal_id is distinct from old.proposal_id
       or new.task_id is distinct from old.task_id
       or new.description is distinct from old.description
       or new.date_of_supply is distinct from old.date_of_supply
       or new.vat_rate_bp is distinct from old.vat_rate_bp
       or new.amount_fils is distinct from old.amount_fils
       or new.vat_fils is distinct from old.vat_fils
       or new.total_fils is distinct from old.total_fils
       or new.issued_at is distinct from old.issued_at
       or new.due_at is distinct from old.due_at
       or new.archived_at is distinct from old.archived_at
       or new.status in ('to_raise', 'no_charge') then
      raise exception 'An issued tax invoice can''t be changed. Issue a credit note instead.' using errcode = '42501';
    end if;
    return new;
  end if;

  -- numbering: the next number is taken in the same transaction that issues the invoice
  if new.issued_at is not null and new.invoice_no is null then
    v_year := extract(year from new.issued_at)::integer;
    new.invoice_no := 'FA-INV-' || v_year || '-' || lpad(public.next_document_number('invoice', v_year)::text, 4, '0');
  elsif tg_op = 'INSERT' and new.issued_at is null then
    new.invoice_no := null;
  elsif tg_op = 'UPDATE' and new.invoice_no is distinct from old.invoice_no then
    raise exception 'Invoice numbers are set by the system.' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
create table public.credit_notes (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices (id),
  credit_note_no text not null unique,
  reason text not null check (length(trim(reason)) > 0),
  vat_rate_bp integer not null check (vat_rate_bp >= 0),
  amount_fils bigint not null check (amount_fils > 0),
  vat_fils bigint not null check (vat_fils >= 0),
  total_fils bigint not null check (total_fils > 0),
  issued_at date not null default public.dubai_today(),
  created_by uuid default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  check (total_fils = amount_fils + vat_fils),
  check (vat_fils = public.vat_half_up(amount_fils, vat_rate_bp))
);
create index credit_notes_invoice_idx on public.credit_notes (invoice_id);

create or replace function public.guard_credit_note_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_invoice public.invoices;
  v_credited bigint;
  v_year integer;
begin
  if tg_op = 'UPDATE' then
    raise exception 'A credit note can''t be changed once issued.' using errcode = '42501';
  end if;

  select * into v_invoice from public.invoices where id = new.invoice_id;
  if v_invoice.issued_at is null then
    raise exception 'A credit note can only be issued against an issued invoice.' using errcode = '23514';
  end if;
  if new.vat_rate_bp <> v_invoice.vat_rate_bp then
    raise exception 'A credit note uses the same VAT rate as its invoice.' using errcode = '23514';
  end if;
  select coalesce(sum(total_fils), 0) into v_credited
  from public.credit_notes where invoice_id = new.invoice_id and archived_at is null;
  if v_credited + new.total_fils > v_invoice.total_fils then
    raise exception 'Credit notes can''t add up to more than the invoice total.' using errcode = '23514';
  end if;

  v_year := extract(year from new.issued_at)::integer;
  new.credit_note_no := 'FA-CN-' || v_year || '-' || lpad(public.next_document_number('credit_note', v_year)::text, 4, '0');
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices (id),
  amount_fils bigint not null check (amount_fils > 0),
  paid_at date not null,
  method text not null check (method in ('bank_transfer', 'cheque', 'cash', 'card', 'other')),
  reference text,
  receipt_path text,
  notes text,
  created_by uuid default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);
create index payments_invoice_idx on public.payments (invoice_id);

create or replace function public.guard_payment_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_invoice public.invoices;
  v_paid bigint;
  v_credited bigint;
begin
  select * into v_invoice from public.invoices where id = new.invoice_id;
  if v_invoice.issued_at is null then
    raise exception 'Payments can only be recorded against an issued invoice.' using errcode = '23514';
  end if;
  if tg_op = 'UPDATE' and (new.invoice_id is distinct from old.invoice_id or new.amount_fils is distinct from old.amount_fils) then
    raise exception 'A recorded payment can''t be changed. Archive it and record it again.' using errcode = '42501';
  end if;
  if new.archived_at is null then
    select coalesce(sum(amount_fils), 0) into v_paid
    from public.payments where invoice_id = new.invoice_id and archived_at is null and id <> new.id;
    select coalesce(sum(total_fils), 0) into v_credited
    from public.credit_notes where invoice_id = new.invoice_id and archived_at is null;
    if v_paid + new.amount_fils > v_invoice.total_fils - v_credited then
      raise exception 'Payments can''t add up to more than the amount still due on the invoice.' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- E-invoicing: FinApt does NOT do the e-invoicing. It refers clients to a
-- third-party provider and only tracks the fee the provider owes FinApt.
-- -----------------------------------------------------------------------------
create table public.einvoicing_engagements (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id),
  provider_name text not null,
  -- which go-live group the client is in (dates come from tax_rules 'einv.*')
  revenue_group text check (revenue_group in ('large', 'small', 'government')),
  asp_appointed_on date,
  go_live_date date,
  fee_owed_to_finapt_fils bigint not null default 0 check (fee_owed_to_finapt_fils >= 0),
  fee_received_on date,
  status text not null default 'referred'
    check (status in ('referred', 'provider_engaged', 'payment_due', 'payment_received')),
  notes text,
  created_by uuid default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);
create index einvoicing_engagements_client_idx on public.einvoicing_engagements (client_id);

alter table public.reminders
  add constraint reminders_invoice_fk foreign key (invoice_id) references public.invoices (id);

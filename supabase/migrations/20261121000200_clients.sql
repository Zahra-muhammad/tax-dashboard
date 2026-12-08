-- =============================================================================
-- Clients: one record each, typed once and reused everywhere.
-- =============================================================================

create table public.clients (
  id uuid primary key default gen_random_uuid(),
  legal_name text not null check (length(trim(legal_name)) > 0),
  trade_name text,
  -- how the business is licensed / set up
  client_type text check (client_type in ('mainland', 'free_zone', 'qfzp', 'individual', 'group_member')),
  -- the person type used by Corporate Tax rules (the team's Excel tracker uses these words)
  legal_form text check (legal_form in ('juridical_person', 'natural_person', 'foundation', 'foreign_branch')),
  trade_license_no text,
  trade_license_expiry date,
  -- Full Emirates ID / passport numbers live in client_identity (restricted).
  -- These masked copies are safe to show in lists: 784-****-****-12
  emirates_id_masked text,
  emirates_id_expiry date,
  passport_masked text,
  passport_expiry date,
  ct_trn text,
  vat_trn text,
  -- financial year end, e.g. month 12 + day 31 = 31 December
  financial_year_end_month smallint check (financial_year_end_month between 1 and 12),
  financial_year_end_day smallint check (financial_year_end_day between 1 and 31),
  tax_treatment text check (tax_treatment in ('standard', 'sbr', 'qfzp', 'exempt')),
  vat_tax_period text check (vat_tax_period in ('monthly', 'quarterly')),
  -- the month the client's own VAT periods start in (e.g. 2 = periods Feb-Apr, May-Jul, ...)
  vat_period_start_month smallint check (vat_period_start_month between 1 and 12),
  address text,
  status text not null default 'onboarding'
    check (status in ('onboarding', 'active', 'waiting_on_client', 'not_responding', 'inactive')),
  owner_id uuid references public.profiles (id),
  parent_client_id uuid references public.clients (id),
  -- money in fils (1 AED = 100 fils)
  last_12m_revenue_fils bigint check (last_12m_revenue_fils >= 0),
  last_12m_taxable_sales_fils bigint check (last_12m_taxable_sales_fils >= 0),
  notes text,
  created_by uuid default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  check (parent_client_id is null or parent_client_id <> id),
  -- both parts of the year end, or neither; and a real calendar day (29 Feb allowed for leap years)
  check ((financial_year_end_month is null) = (financial_year_end_day is null)),
  check (
    financial_year_end_month is null
    or financial_year_end_day <= case financial_year_end_month
         when 2 then 29
         when 4 then 30 when 6 then 30 when 9 then 30 when 11 then 30
         else 31 end
  ),
  check (vat_tax_period is null or vat_period_start_month is not null)
);

-- No two clients may share a TRN or a trade licence number.
create unique index clients_ct_trn_key on public.clients (ct_trn) where ct_trn is not null and archived_at is null;
create unique index clients_vat_trn_key on public.clients (vat_trn) where vat_trn is not null and archived_at is null;
create unique index clients_trade_license_key on public.clients (lower(trade_license_no)) where trade_license_no is not null and archived_at is null;
create index clients_owner_idx on public.clients (owner_id);
create index clients_status_idx on public.clients (status);
create index clients_name_idx on public.clients (lower(legal_name));

-- Only the Head of department or an Admin can hand a client to another owner.
create or replace function public.guard_client_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user = 'authenticated' and not public.is_head_or_admin() then
    if new.owner_id is distinct from old.owner_id then
      raise exception 'Only the Head of department or an Admin can change a client''s owner.' using errcode = '42501';
    end if;
  end if;
  -- the masked copies are written only by set_client_identity()
  if current_user = 'authenticated'
     and (new.emirates_id_masked is distinct from old.emirates_id_masked
          or new.passport_masked is distinct from old.passport_masked) then
    raise exception 'Use the identity form to change Emirates ID or passport numbers.' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- Full identity numbers (UAE Personal Data Protection Law).
-- Nobody can read this table directly. Staff use reveal_client_identity(),
-- which logs who viewed which client's numbers.
-- -----------------------------------------------------------------------------
create table public.client_identity (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null unique references public.clients (id),
  emirates_id_no text,
  passport_no text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);

create or replace function public.set_client_identity(
  p_client_id uuid,
  p_emirates_id_no text,
  p_passport_no text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_eid text := nullif(trim(p_emirates_id_no), '');
  v_pp text := nullif(trim(p_passport_no), '');
begin
  if not public.is_staff() then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.clients where id = p_client_id and archived_at is null) then
    raise exception 'Client not found.' using errcode = 'P0002';
  end if;

  insert into public.client_identity (client_id, emirates_id_no, passport_no)
  values (p_client_id, v_eid, v_pp)
  on conflict (client_id)
  do update set emirates_id_no = excluded.emirates_id_no, passport_no = excluded.passport_no;

  update public.clients
  set emirates_id_masked = public.mask_identity_number(v_eid, 'emirates_id'),
      passport_masked = public.mask_identity_number(v_pp, 'passport')
  where id = p_client_id;
end;
$$;

create or replace function public.reveal_client_identity(p_client_id uuid)
returns table (emirates_id_no text, passport_no text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_staff() then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;

  insert into public.audit_log (user_id, entity, entity_id, action, before, after)
  values (auth.uid(), 'clients', p_client_id, 'view_pii', null,
          jsonb_build_object('viewed', 'emirates_id_no, passport_no'));

  return query
    select ci.emirates_id_no, ci.passport_no
    from public.client_identity ci
    where ci.client_id = p_client_id and ci.archived_at is null;
end;
$$;

-- -----------------------------------------------------------------------------
create table public.client_contacts (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id),
  name text not null check (length(trim(name)) > 0),
  role text,
  email text,
  phone text,
  is_primary boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);
create index client_contacts_client_idx on public.client_contacts (client_id);
create unique index client_contacts_one_primary on public.client_contacts (client_id) where is_primary and archived_at is null;

-- task_id foreign key is added in the tasks migration
create table public.client_documents (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id),
  task_id uuid,
  doc_type text not null check (length(trim(doc_type)) > 0),
  file_path text not null,          -- path inside the private 'client-documents' bucket
  file_name text,
  mime_type text,
  size_bytes bigint check (size_bytes >= 0),
  expiry_date date,
  uploaded_by uuid default auth.uid() references public.profiles (id),
  received_at timestamptz not null default now(),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);
create index client_documents_client_idx on public.client_documents (client_id);
create index client_documents_expiry_idx on public.client_documents (expiry_date) where expiry_date is not null;

create table public.communications (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id),
  task_id uuid,
  channel text not null check (channel in ('email', 'call', 'whatsapp', 'meeting')),
  direction text not null default 'outgoing' check (direction in ('incoming', 'outgoing')),
  summary text not null check (length(trim(summary)) > 0),
  by_user uuid default auth.uid() references public.profiles (id),
  at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);
create index communications_client_idx on public.communications (client_id, at desc);

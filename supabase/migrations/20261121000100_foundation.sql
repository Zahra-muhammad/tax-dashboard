-- =============================================================================
-- FinApt Tax admin panel: foundation
-- Profiles (staff accounts), role helpers, audit log, delete/archive guards,
-- document number counters, job run log, login rate-limit log, demo registry.
--
-- Conventions used in every migration:
--   * every table has id (uuid), created_at, updated_at, archived_at
--   * money is stored as bigint FILS (1 AED = 100 fils), never as decimals
--   * calendar dates are stored as `date` (never timestamps) so time zones can
--     never shift a deadline by a day. "Today" means today in Asia/Dubai.
--   * nobody hard-deletes business records: they set archived_at instead
-- =============================================================================

-- "Today" in Dubai. Use this instead of current_date (which is UTC on Supabase).
create or replace function public.dubai_today()
returns date
language sql
stable
set search_path = ''
as $$
  select (now() at time zone 'Asia/Dubai')::date
$$;

-- Keeps updated_at current on every UPDATE.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- Staff profiles. One row per Supabase auth user. Clients never get a login.
-- -----------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null check (length(trim(full_name)) > 0),
  email text not null,
  role text not null default 'staff' check (role in ('admin', 'head', 'staff')),
  active boolean not null default true,
  -- set when an Admin creates the account with a temporary password
  must_change_password boolean not null default false,
  daily_summary_email boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);
create unique index profiles_email_key on public.profiles (lower(email));

-- Role helpers used by every RLS policy. SECURITY DEFINER so that reading
-- profiles inside a policy does not recurse into the profiles policies.
-- An inactive or archived profile has no role, so it can see nothing.
create or replace function public.app_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.role
  from public.profiles p
  where p.id = auth.uid()
    and p.active
    and p.archived_at is null
$$;

create or replace function public.is_staff()
returns boolean
language sql
stable
set search_path = ''
as $$
  select public.app_role() is not null
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(public.app_role() = 'admin', false)
$$;

create or replace function public.is_head()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(public.app_role() = 'head', false)
$$;

create or replace function public.is_head_or_admin()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(public.app_role() in ('admin', 'head'), false)
$$;

-- When an Admin creates a staff account (through the Supabase admin API, with
-- the service-role key), create the matching profile. The role comes from
-- app_metadata, which only the service role can set, so nobody can give
-- themselves a role.
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name, role, must_change_password)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), split_part(coalesce(new.email, 'user'), '@', 1)),
    case
      when new.raw_app_meta_data ->> 'role' in ('admin', 'head', 'staff') then new.raw_app_meta_data ->> 'role'
      else 'staff'
    end,
    coalesce((new.raw_app_meta_data ->> 'must_change_password')::boolean, false)
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_auth_user();

-- Only an Admin may change someone's role, active flag, email or archive state.
-- Everyone may change their own name and preferences.
create or replace function public.guard_profile_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user = 'authenticated' and not public.is_admin() then
    if new.role is distinct from old.role
       or new.active is distinct from old.active
       or new.email is distinct from old.email
       or new.archived_at is distinct from old.archived_at then
      raise exception 'Only an Admin can change roles, access or email addresses.'
        using errcode = '42501';
    end if;
    -- staff can clear their own must_change_password flag, never set it
    if new.must_change_password and not old.must_change_password then
      raise exception 'Not allowed.' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

create trigger profiles_guard_update
  before update on public.profiles
  for each row execute function public.guard_profile_update();

-- -----------------------------------------------------------------------------
-- Audit log: who changed what, when, with before and after values.
-- Written only by triggers. Nobody can edit or delete it.
-- -----------------------------------------------------------------------------
create table public.audit_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid,                     -- null = the system (daily jobs, seed)
  entity text not null,             -- table name, e.g. 'clients'
  entity_id uuid,
  action text not null,             -- create | update | archive | restore | stage_change | reassign | approve | view_pii | ...
  before jsonb,
  after jsonb,
  at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);
create index audit_log_entity_idx on public.audit_log (entity, entity_id, at desc);
create index audit_log_user_idx on public.audit_log (user_id, at desc);

-- Masks an identity number for display and for the audit log.
-- Emirates ID 784-1990-1234567-1 -> 784-****-****-71 ; passport N1234567 -> ******567
create or replace function public.mask_identity_number(p_value text, p_kind text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := regexp_replace(coalesce(p_value, ''), '[^0-9A-Za-z]', '', 'g');
begin
  if p_value is null then
    return null;
  end if;
  if length(v) < 6 then
    return '****';
  end if;
  if p_kind = 'emirates_id' then
    return left(v, 3) || '-****-****-' || right(v, 2);
  end if;
  return '******' || right(v, 3);
end;
$$;

-- Generic audit trigger. For updates it stores only the columns that changed.
create or replace function public.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_before jsonb;
  v_after jsonb;
  v_action text;
  v_id uuid;
begin
  if tg_op in ('UPDATE', 'DELETE') then
    v_old := to_jsonb(old) - 'updated_at';
  end if;
  if tg_op in ('UPDATE', 'INSERT') then
    v_new := to_jsonb(new) - 'updated_at';
  end if;

  -- Never copy full identity numbers into the audit log.
  if tg_table_name = 'client_identity' then
    if v_old is not null then
      v_old := v_old
        || jsonb_build_object('emirates_id_no', public.mask_identity_number(v_old ->> 'emirates_id_no', 'emirates_id'))
        || jsonb_build_object('passport_no', public.mask_identity_number(v_old ->> 'passport_no', 'passport'));
    end if;
    if v_new is not null then
      v_new := v_new
        || jsonb_build_object('emirates_id_no', public.mask_identity_number(v_new ->> 'emirates_id_no', 'emirates_id'))
        || jsonb_build_object('passport_no', public.mask_identity_number(v_new ->> 'passport_no', 'passport'));
    end if;
  end if;

  if tg_op = 'INSERT' then
    v_id := (v_new ->> 'id')::uuid;
    v_after := v_new;
    v_action := 'create';
  elsif tg_op = 'DELETE' then
    v_id := (v_old ->> 'id')::uuid;
    v_before := v_old;
    v_action := 'delete';
  else
    v_id := (v_new ->> 'id')::uuid;
    select jsonb_object_agg(o.key, o.value) into v_before
      from jsonb_each(v_old) o
      where v_new -> o.key is distinct from o.value;
    select jsonb_object_agg(n.key, n.value) into v_after
      from jsonb_each(v_new) n
      where v_old -> n.key is distinct from n.value;
    if v_after is null then
      return null; -- nothing really changed
    end if;
    v_action := case
      when v_after ? 'archived_at' and v_after ->> 'archived_at' is not null then 'archive'
      when v_after ? 'archived_at' then 'restore'
      when v_after ? 'stage' then 'stage_change'
      when v_after ? 'assignee_id' or v_after ? 'owner_id' then 'reassign'
      when (v_after ? 'approved_by' and v_after ->> 'approved_by' is not null)
        or (v_after ? 'confirmed_by_tax_team' and (v_after ->> 'confirmed_by_tax_team')::boolean)
        or (v_after ? 'reviewer_signed_off_at' and v_after ->> 'reviewer_signed_off_at' is not null)
        or (v_after ? 'status' and v_after ->> 'status' = 'approved') then 'approve'
      else 'update'
    end;
  end if;

  insert into public.audit_log (user_id, entity, entity_id, action, before, after)
  values (auth.uid(), tg_table_name, v_id, v_action, v_before, v_after);
  return null;
end;
$$;

-- The audit log is append-only. Updates are never allowed. Deletes are allowed
-- only for demo rows, during `npm run seed:reset` (direct database connection).
create or replace function public.guard_audit_log()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE'
     and current_setting('app.allow_hard_delete', true) = 'on'
     and current_user not in ('authenticated', 'anon')
     and exists (select 1 from public.demo_rows d where d.row_id = old.entity_id) then
    return old;
  end if;
  raise exception 'The audit log is read-only.' using errcode = '42501';
end;
$$;

-- -----------------------------------------------------------------------------
-- Guards shared by business tables
-- -----------------------------------------------------------------------------

-- No hard deletes. Records are archived (archived_at) instead.
-- The only exception is wiping DEMO rows with `npm run seed:reset`, which runs
-- over a direct database connection and switches the flag on for one transaction.
create or replace function public.prevent_hard_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_setting('app.allow_hard_delete', true) = 'on'
     and current_user not in ('authenticated', 'anon')
     and exists (select 1 from public.demo_rows d where d.row_id = old.id) then
    return old;
  end if;
  raise exception 'Records in "%" cannot be deleted. Archive them instead.', tg_table_name
    using errcode = '42501';
end;
$$;

-- Staff cannot archive (soft-delete) or restore anything.
create or replace function public.guard_archive()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user = 'authenticated' and not public.is_head_or_admin() then
    if tg_op = 'INSERT' and new.archived_at is not null then
      raise exception 'Only the Head of department or an Admin can archive records.' using errcode = '42501';
    end if;
    if tg_op = 'UPDATE' and new.archived_at is distinct from old.archived_at then
      raise exception 'Only the Head of department or an Admin can archive records.' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- Demo data registry: every row created by `npm run seed` is listed here so
-- `npm run seed:reset` can remove exactly those rows and nothing else.
-- -----------------------------------------------------------------------------
create table public.demo_rows (
  id uuid primary key default gen_random_uuid(),
  table_name text not null,
  row_id uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  unique (table_name, row_id)
);
create index demo_rows_row_idx on public.demo_rows (row_id);

-- -----------------------------------------------------------------------------
-- Document numbers (proposal refs, invoice numbers, credit note numbers).
-- A counter row is locked and incremented inside the same transaction that
-- inserts the document, so two people clicking at once can never get the same
-- number, and a rolled-back transaction leaves no gap.
-- -----------------------------------------------------------------------------
create table public.number_counters (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('proposal', 'invoice', 'credit_note')),
  year integer not null check (year between 2000 and 2999),
  last_value integer not null default 0 check (last_value >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  unique (kind, year)
);

create or replace function public.next_document_number(p_kind text, p_year integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v integer;
begin
  insert into public.number_counters (kind, year, last_value)
  values (p_kind, p_year, 1)
  on conflict (kind, year)
  do update set last_value = public.number_counters.last_value + 1, updated_at = now()
  returning last_value into v;
  return v;
end;
$$;

-- -----------------------------------------------------------------------------
-- Daily job runs. One row per job per day makes the jobs idempotent:
-- a second run on the same day finds the row and does nothing.
-- -----------------------------------------------------------------------------
create table public.job_runs (
  id uuid primary key default gen_random_uuid(),
  job_name text not null,
  run_date date not null,
  status text not null default 'running' check (status in ('running', 'succeeded', 'failed')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  unique (job_name, run_date)
);

-- -----------------------------------------------------------------------------
-- Login attempts, for rate limiting. Emails are stored hashed.
-- -----------------------------------------------------------------------------
create table public.login_attempts (
  id uuid primary key default gen_random_uuid(),
  email_hash text not null,
  ip text,
  succeeded boolean not null,
  at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);
create index login_attempts_email_idx on public.login_attempts (email_hash, at desc);
create index login_attempts_ip_idx on public.login_attempts (ip, at desc);

-- -----------------------------------------------------------------------------
-- Settings: operational values (not tax law). Tax law numbers live in tax_rules.
-- -----------------------------------------------------------------------------
create table public.settings (
  id uuid primary key default gen_random_uuid(),
  key text not null unique check (key ~ '^[a-z0-9_.]+$'),
  value jsonb,
  label text not null,
  description text,
  category text not null default 'general',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);

-- -----------------------------------------------------------------------------
-- UAE public holidays (Admin loads the official list each year).
-- Used for business-day counting. The weekend (Saturday, Sunday) is in settings.
-- -----------------------------------------------------------------------------
create table public.public_holidays (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  name text not null check (length(trim(name)) > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);
create unique index public_holidays_date_key on public.public_holidays (date) where archived_at is null;

-- -----------------------------------------------------------------------------
-- Tax rules (section 5A). Versioned by date: a calculation or deadline always
-- uses the version in force on the relevant date, never just "the latest".
--   value + unit:
--     fils           money, e.g. 37500000 = AED 375,000
--     basis_points   rates, e.g. 900 = 9%
--     months | years | days | business_days | count
--     date           e.g. 2029-12-31
--     month_day      e.g. 03-31 (31 March of a given year)
--     eur            whole euros (Pillar Two thresholds)
--     boolean        true / false
-- -----------------------------------------------------------------------------
create table public.tax_rules (
  id uuid primary key default gen_random_uuid(),
  key text not null check (key ~ '^[a-z0-9_.]+$'),
  category text not null check (category in ('CT', 'VAT', 'PROCEDURES', 'PENALTIES', 'TP', 'EINV', 'P2')),
  name text not null,
  value text not null,
  unit text not null check (unit in ('fils', 'basis_points', 'months', 'years', 'days', 'business_days', 'count', 'date', 'month_day', 'eur', 'boolean')),
  explanation text,                 -- plain-English note for staff
  legal_reference text not null,    -- law (and article when the tax team adds it)
  source_url text,
  effective_from date not null,
  effective_to date,                -- null = still in force
  confirmed_by_tax_team boolean not null default false,
  confirmed_by uuid references public.profiles (id),
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  check (effective_to is null or effective_to >= effective_from),
  check (
    (unit in ('fils', 'basis_points', 'months', 'years', 'days', 'business_days', 'count', 'eur') and value ~ '^-?[0-9]+$')
    or (unit = 'date' and value ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
    or (unit = 'month_day' and value ~ '^[0-9]{2}-[0-9]{2}$')
    or (unit = 'boolean' and value in ('true', 'false'))
  ),
  unique (key, effective_from)
);
create index tax_rules_key_idx on public.tax_rules (key, effective_from);

-- Versions of the same rule must not overlap in time.
create or replace function public.guard_tax_rule_overlap()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.archived_at is null and exists (
    select 1 from public.tax_rules r
    where r.key = new.key
      and r.id <> new.id
      and r.archived_at is null
      and daterange(r.effective_from, r.effective_to, '[]') && daterange(new.effective_from, new.effective_to, '[]')
  ) then
    raise exception 'Tax rule "%" already has a version in force for part of % to %. Close the old version first.',
      new.key, new.effective_from, coalesce(new.effective_to::text, 'open-ended')
      using errcode = '23P01';
  end if;
  return new;
end;
$$;

-- A rule's value never changes in place: an Admin creates a new version.
-- The Head of department confirms rules (and may only touch the confirmation).
create or replace function public.guard_tax_rule_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.key is distinct from old.key
     or new.value is distinct from old.value
     or new.unit is distinct from old.unit
     or new.effective_from is distinct from old.effective_from then
    raise exception 'A tax rule''s value and dates cannot be edited. Create a new version instead.'
      using errcode = '42501';
  end if;
  if old.effective_to is not null and new.effective_to is distinct from old.effective_to then
    raise exception 'This version is already closed.' using errcode = '42501';
  end if;
  if current_user = 'authenticated' then
    if public.is_head() then
      if new.effective_to is distinct from old.effective_to
         or new.name is distinct from old.name
         or new.legal_reference is distinct from old.legal_reference
         or new.source_url is distinct from old.source_url
         or new.explanation is distinct from old.explanation
         or new.archived_at is distinct from old.archived_at then
        raise exception 'The Head of department can only confirm rules.' using errcode = '42501';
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
        raise exception 'Only the Head of department confirms tax rules.' using errcode = '42501';
      end if;
    end if;
  end if;
  return new;
end;
$$;

-- New versions always start unconfirmed when an Admin creates them.
create or replace function public.guard_tax_rule_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user = 'authenticated' then
    new.confirmed_by_tax_team := false;
    new.confirmed_by := null;
    new.confirmed_at := null;
  end if;
  return new;
end;
$$;

-- Admin helper: create a new version of a rule and close the previous one,
-- in one transaction. Returns the new version's id.
create or replace function public.create_tax_rule_version(
  p_key text,
  p_value text,
  p_effective_from date,
  p_legal_reference text,
  p_source_url text default null,
  p_explanation text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prev public.tax_rules;
  v_id uuid;
begin
  if not public.is_admin() then
    raise exception 'Only an Admin can change tax rules.' using errcode = '42501';
  end if;

  select * into v_prev
  from public.tax_rules
  where key = p_key and archived_at is null
  order by effective_from desc
  limit 1;

  if v_prev.id is null then
    raise exception 'Unknown tax rule "%".', p_key using errcode = 'P0002';
  end if;
  if p_effective_from <= v_prev.effective_from then
    raise exception 'A new version must start after the current one (which starts %).', v_prev.effective_from
      using errcode = '22023';
  end if;

  if v_prev.effective_to is null or v_prev.effective_to >= p_effective_from then
    update public.tax_rules set effective_to = p_effective_from - 1 where id = v_prev.id;
  end if;

  insert into public.tax_rules (key, category, name, value, unit, explanation, legal_reference, source_url, effective_from)
  values (p_key, v_prev.category, v_prev.name, p_value, v_prev.unit,
          coalesce(p_explanation, v_prev.explanation), p_legal_reference, p_source_url, p_effective_from)
  returning id into v_id;

  return v_id;
end;
$$;

-- Admin helper: change a setting (gives a clear error to anyone else).
create or replace function public.update_setting(p_key text, p_value jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only an Admin can change settings.' using errcode = '42501';
  end if;
  update public.settings set value = p_value where key = p_key and archived_at is null;
  if not found then
    raise exception 'Unknown setting "%".', p_key using errcode = 'P0002';
  end if;
end;
$$;

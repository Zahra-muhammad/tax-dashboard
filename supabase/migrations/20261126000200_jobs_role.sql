-- =============================================================================
-- A limited database role for the daily job (spec update of 26 Nov 2026)
--
-- Until now the daily job connected with the database OWNER's password, which
-- can do anything. It now connects as `finapt_jobs`, a role that can only read
-- and write what the job needs:
--   * it can't delete anything (no DELETE or TRUNCATE privilege anywhere);
--   * it can't read the full Emirates ID / passport numbers (client_identity),
--     the audit log, or login attempts;
--   * it can't change tax rules, services, settings or templates (read only).
--
-- The role is created WITHOUT a login. To switch it on, the Admin runs this once
-- in the Supabase SQL editor, with a long random password (see README §5):
--   alter role finapt_jobs with login password '...';
-- and puts the connection string in JOBS_DB_URL.
--
-- The guard triggers treat any role other than `authenticated` (staff logins) as
-- the system, so they behave for this role exactly as they did for the owner.
-- =============================================================================

-- 1. request_uid(): the same value as auth.uid() (the logged-in user's id, or null).
--    Column defaults used auth.uid() directly, which needs access to Supabase's
--    `auth` schema. The job role doesn't get that, so the defaults now go through
--    this small wrapper instead. For staff logins nothing changes.
create or replace function public.request_uid()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid()
$$;
revoke execute on function public.request_uid() from public, anon;
grant execute on function public.request_uid() to authenticated, service_role;

do $$
declare
  r record;
begin
  for r in
    select table_name, column_name
    from information_schema.columns
    where table_schema = 'public' and column_default = 'auth.uid()'
  loop
    execute format('alter table public.%I alter column %I set default public.request_uid()', r.table_name, r.column_name);
  end loop;
end;
$$;

-- 2. The role itself (no login until the Admin gives it a password).
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'finapt_jobs') then
    create role finapt_jobs nologin;
  end if;
end;
$$;
comment on role finapt_jobs is 'FinApt daily job: reads and writes only what the job needs. Never deletes.';

grant usage on schema public to finapt_jobs;

-- 3. What it may read and write. Every table it touches gets a matching RLS
--    policy for this role only; staff policies are unchanged.
do $$
declare
  t text;
  read_only text[] := array[
    'services', 'tracker_types', 'deadline_rules', 'tax_rules', 'public_holidays', 'settings',
    'email_templates', 'service_checklist_items', 'profiles', 'client_contacts', 'payments', 'proposal_lines'
  ];
  -- table => what it may do besides reading
  writes jsonb := jsonb_build_object(
    'tasks', 'insert, update',          -- new repeating tasks (create_task)
    'task_checklist', 'insert',         -- their checklists
    'recurrences', 'update',            -- next run date
    'clients', 'update',                -- "Not responding" after the day-14 reminder
    'proposals', 'update',              -- expired, next retainer date
    'invoices', 'insert, update',       -- overdue, next retainer invoice (to raise)
    'reminders', 'insert',              -- one row per reminder, never twice
    'notifications', 'insert',          -- the updates feed
    'email_outbox', 'insert',           -- client emails (held while EMAIL_LIVE is off)
    'job_runs', 'insert, update'        -- one run record per job per day
  );
  k text;
begin
  foreach t in array read_only loop
    execute format('grant select on public.%I to finapt_jobs', t);
    execute format('create policy %I on public.%I for select to finapt_jobs using (true)', t || '_jobs_read', t);
  end loop;

  for k in select jsonb_object_keys(writes) loop
    execute format('grant select, %s on public.%I to finapt_jobs', writes ->> k, k);
    execute format('create policy %I on public.%I for select to finapt_jobs using (true)', k || '_jobs_read', k);
    if (writes ->> k) like '%insert%' then
      execute format('create policy %I on public.%I for insert to finapt_jobs with check (true)', k || '_jobs_insert', k);
    end if;
    if (writes ->> k) like '%update%' then
      execute format('create policy %I on public.%I for update to finapt_jobs using (true) with check (true)', k || '_jobs_update', k);
    end if;
  end loop;
end;
$$;

-- 4. The functions the job calls (directly, or inside the guard triggers it fires).
grant execute on function
  public.create_task(jsonb),
  public.nullif_blank(text),
  public.dubai_today(),
  public.vat_half_up(bigint, integer),
  public.request_uid(),
  public.app_role(),
  public.is_staff(),
  public.is_admin(),
  public.is_head(),
  public.is_head_or_admin()
to finapt_jobs;

-- 5. The demo-wipe exception (seed:reset) is for the database owner only.
create or replace function public.guard_audit_log()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE'
     and current_setting('app.allow_hard_delete', true) = 'on'
     and current_user not in ('authenticated', 'anon', 'service_role', 'finapt_jobs')
     and exists (select 1 from public.demo_rows d where d.row_id = old.entity_id) then
    return old;
  end if;
  raise exception 'The audit log is read-only.' using errcode = '42501';
end;
$$;

create or replace function public.prevent_hard_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_setting('app.allow_hard_delete', true) = 'on'
     and current_user not in ('authenticated', 'anon', 'service_role', 'finapt_jobs')
     and exists (select 1 from public.demo_rows d where d.row_id = old.id) then
    return old;
  end if;
  raise exception 'Records in "%" cannot be deleted. Archive them instead.', tg_table_name
    using errcode = '42501';
end;
$$;

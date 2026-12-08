-- =============================================================================
-- Audit log and no-delete lockdown (spec update of 26 Nov 2026, section 3)
--
-- The spec now says the audit log must be "impossible to change or delete
-- (even for the service role)", and that no one can hard-delete records.
--
-- Already in place before this migration:
--   * a row trigger (guard_audit_log) refuses UPDATE and DELETE on audit_log;
--   * a row trigger (prevent_hard_delete) refuses DELETE on business tables;
--   * logged-in staff can only read the audit log.
--
-- The gaps this closes:
--   1. The service role (the all-powerful API key) had every privilege on every
--      table, so it could INSERT made-up audit rows and TRUNCATE tables.
--      TRUNCATE skips row triggers, so it got past both guards.
--   2. The demo-wipe exception (npm run seed:reset may delete DEMO rows and their
--      audit rows) was open to any role except staff, so the service role could
--      use it too. Now only a direct database connection (the owner) can.
--   3. TRUNCATE is now refused for everyone, including the database owner, on the
--      audit log and on every table that has a no-delete guard.
--
-- Audit rows are still written: audit_row_change() and reveal_client_identity()
-- are SECURITY DEFINER, so they insert as the table owner, not as the caller.
-- =============================================================================

-- 1. The service role can read the audit log, nothing else.
revoke insert, update, delete, truncate on public.audit_log from service_role, anon, authenticated;
grant select on public.audit_log to service_role;

-- TRUNCATE is a hard delete that skips the row triggers: nobody gets it through the API.
revoke truncate on all tables in schema public from service_role, anon, authenticated;

-- 2. The demo-wipe exception is for the database owner only (seed:reset runs over
--    a direct connection). Same logic as before, with service_role added to the
--    roles that can never use it.
create or replace function public.guard_audit_log()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE'
     and current_setting('app.allow_hard_delete', true) = 'on'
     and current_user not in ('authenticated', 'anon', 'service_role')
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
     and current_user not in ('authenticated', 'anon', 'service_role')
     and exists (select 1 from public.demo_rows d where d.row_id = old.id) then
    return old;
  end if;
  raise exception 'Records in "%" cannot be deleted. Archive them instead.', tg_table_name
    using errcode = '42501';
end;
$$;

-- 3. Refuse TRUNCATE for everyone, owner included, on every guarded table.
create or replace function public.refuse_truncate()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_table_name = 'audit_log' then
    raise exception 'The audit log is read-only.' using errcode = '42501';
  end if;
  raise exception 'Records in "%" cannot be deleted. Archive them instead.', tg_table_name
    using errcode = '42501';
end;
$$;
revoke execute on function public.refuse_truncate() from public, anon, authenticated;

do $$
declare
  t text;
begin
  -- every table that already has a no-delete guard (the audit log included)
  for t in
    select distinct c.relname
    from pg_trigger tr
    join pg_class c on c.oid = tr.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    join pg_proc p on p.oid = tr.tgfoid
    where n.nspname = 'public'
      and not tr.tgisinternal
      and p.proname in ('prevent_hard_delete', 'guard_audit_log')
  loop
    execute format(
      'create trigger %I before truncate on public.%I for each statement execute function public.refuse_truncate()',
      t || '_no_truncate', t);
  end loop;
end;
$$;

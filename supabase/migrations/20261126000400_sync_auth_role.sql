-- =============================================================================
-- Give new logins the role they were created with (bug found 26 Nov 2026)
--
-- The profile is made by a trigger when a login is INSERTED into auth.users
-- (handle_new_auth_user, 20261121000100_foundation.sql), reading the role from
-- app_metadata. But Supabase's admin API (auth.admin.createUser) inserts the
-- login FIRST and adds the app_metadata (role, must_change_password) in a second
-- step. So the insert trigger never saw the role, and every new login became
-- "staff": the first Admin from `npm run create-admin`, people added in
-- Settings → Users, and the "must change the temporary password" flag.
--
-- This trigger copies role and must_change_password to the profile whenever
-- Supabase changes them in app_metadata. Only the service role (Supabase's admin
-- side) can change app_metadata, so nobody can give themselves a role.
-- =============================================================================
create or replace function public.sync_auth_user_metadata()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_new_role text := new.raw_app_meta_data ->> 'role';
  v_old_role text := old.raw_app_meta_data ->> 'role';
  v_new_flag text := new.raw_app_meta_data ->> 'must_change_password';
  v_old_flag text := old.raw_app_meta_data ->> 'must_change_password';
begin
  -- only when the value really changed, so later edits elsewhere never undo anything
  if v_new_role is distinct from v_old_role and v_new_role in ('admin', 'head', 'staff') then
    update public.profiles set role = v_new_role where id = new.id;
  end if;
  if v_new_flag is distinct from v_old_flag and v_new_flag in ('true', 'false') then
    update public.profiles set must_change_password = (v_new_flag = 'true') where id = new.id;
  end if;
  return new;
end;
$$;
revoke execute on function public.sync_auth_user_metadata() from public, anon, authenticated;

drop trigger if exists on_auth_user_metadata_changed on auth.users;
create trigger on_auth_user_metadata_changed
  after update of raw_app_meta_data on auth.users
  for each row execute function public.sync_auth_user_metadata();

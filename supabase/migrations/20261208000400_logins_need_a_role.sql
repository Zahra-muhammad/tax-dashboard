-- =============================================================================
-- Only logins an Admin created can use the app (8 Dec 2026)
--
-- Every new login gets a profile (handle_new_auth_user, 20261121000100_foundation.sql).
-- Until now that profile was an ACTIVE Staff member straight away, whoever made
-- the login. Logins are meant to be made only by an Admin (Settings → Users,
-- `npm run create-admin`, the demo seed), all through Supabase's admin side, which
-- also gives the login its role in app_metadata. But:
-- with "Allow new users to sign up" left on in Supabase, anyone could make
-- their own login with the public key (it's in every browser) and confirm their
-- own email.
--
-- Now a profile is only ACTIVE once its login has a role in app_metadata. Only
-- Supabase's admin side (the service role) can set app_metadata, so a login made
-- any other way stays switched off: it can't open the app (login refuses it) and
-- the database ignores it (app_role() only counts active profiles).
--
-- Nothing changes for the Admin's tools: Supabase's admin API inserts the login
-- first and adds the role a moment later (see 20261126000400_sync_auth_role.sql),
-- and that FIRST role now also switches the profile on. Later role changes never
-- switch a deactivated person back on (only "Reactivate" does).
-- Existing profiles are not touched.
-- =============================================================================

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text := new.raw_app_meta_data ->> 'role';
  v_has_role boolean := coalesce(new.raw_app_meta_data ->> 'role' in ('admin', 'head', 'staff'), false);
begin
  insert into public.profiles (id, email, full_name, role, must_change_password, active)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), split_part(coalesce(new.email, 'user'), '@', 1)),
    case when v_has_role then v_role else 'staff' end,
    coalesce((new.raw_app_meta_data ->> 'must_change_password')::boolean, false),
    -- no role from the Admin (yet): switched off
    v_has_role
  );
  return new;
end;
$$;
revoke execute on function public.handle_new_auth_user() from public, anon, authenticated;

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
    update public.profiles
       set role = v_new_role,
           -- the login's FIRST role (given by an Admin's tools) switches it on;
           -- a later change of role leaves "Deactivated" alone
           active = case when v_old_role is null then true else active end
     where id = new.id;
  end if;
  if v_new_flag is distinct from v_old_flag and v_new_flag in ('true', 'false') then
    update public.profiles set must_change_password = (v_new_flag = 'true') where id = new.id;
  end if;
  return new;
end;
$$;
revoke execute on function public.sync_auth_user_metadata() from public, anon, authenticated;

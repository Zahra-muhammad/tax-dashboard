-- =============================================================================
-- 1. The minimum fee before Head approval is a setting (never a figure in the code),
--    and it is the Head of department's to set. An Admin can set it too. While it is
--    not set, no proposal needs approval.
-- 2. Which Supabase project this is: "test" (tests and demos, e.g. finapt-tax-test)
--    or "live" (real clients). It is set ONCE from your computer
--    (npm run project:mark-test / project:mark-live) and can't be changed in the app
--    or flipped later. The browser tests, the live security tests, seed and seed:reset
--    refuse to run unless it says "test".
-- =============================================================================

update public.settings
set label = 'Minimum fee before Head approval (AED)',
    description = 'Any proposal with a fee below this needs the Head of department''s approval before it is sent. Set by the Head of department. Not set: no proposal needs approval.'
where key = 'min_fee_for_approval_fils';

insert into public.settings (key, value, label, description, category) values
  ('project_environment', 'null', 'Supabase project',
   'test = tests and demos (e.g. finapt-tax-test); live = real clients. Set once from your computer with npm run project:mark-test or project:mark-live. Browser tests, live security tests, seed and seed:reset only run on a test project.',
   'security')
on conflict (key) do nothing;

create or replace function public.update_setting(p_key text, p_value jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_key = 'project_environment' then
    raise exception 'Which project this is (test or live) is set once from your computer: npm run project:mark-test or project:mark-live.' using errcode = '42501';
  end if;
  -- the Head of department sets the minimum fee for approval; everything else is the Admin's
  if not (public.is_admin() or (p_key = 'min_fee_for_approval_fils' and public.is_head())) then
    raise exception 'Only an Admin can change this setting.' using errcode = '42501';
  end if;
  update public.settings set value = p_value where key = p_key and archived_at is null;
  if not found then
    raise exception 'Unknown setting "%".', p_key using errcode = 'P0002';
  end if;
end;
$$;

-- the project kind: set once, by the owner's script only, to "test" or "live"
create or replace function public.guard_project_environment()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.key <> 'project_environment' then
    return new;
  end if;
  if current_user in ('authenticated', 'anon') then
    raise exception 'Which project this is (test or live) is set once from your computer.' using errcode = '42501';
  end if;
  if new.key is distinct from old.key or new.archived_at is distinct from old.archived_at then
    raise exception 'The project kind setting can''t be renamed or archived.' using errcode = '42501';
  end if;
  if new.value is distinct from old.value then
    if old.value is not null and old.value <> 'null'::jsonb then
      raise exception 'This project is already marked "%". It can''t be changed.', old.value #>> '{}' using errcode = '42501';
    end if;
    if coalesce(new.value #>> '{}', '') not in ('test', 'live') then
      raise exception 'A project is marked "test" or "live".' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

create trigger settings_guard_project_environment
  before update on public.settings
  for each row execute function public.guard_project_environment();

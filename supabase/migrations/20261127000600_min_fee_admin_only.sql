-- =============================================================================
-- The minimum fee before Head approval: the Head of department decides the figure,
-- an Admin enters it (the plan). Only an Admin changes any setting again; the Head
-- keeps approving proposals with a fee below it. The project kind (test / live)
-- still can't be set from the app at all.
-- =============================================================================

update public.settings
set description = 'Any proposal with a fee below this needs the Head of department''s approval before it is sent. The Head of department decides the figure; an Admin enters it. Not set: no proposal needs approval.'
where key = 'min_fee_for_approval_fils';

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
  if not public.is_admin() then
    raise exception 'Only an Admin can change settings.' using errcode = '42501';
  end if;
  update public.settings set value = p_value where key = p_key and archived_at is null;
  if not found then
    raise exception 'Unknown setting "%".', p_key using errcode = 'P0002';
  end if;
end;
$$;

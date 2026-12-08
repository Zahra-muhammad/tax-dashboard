-- =============================================================================
-- "Add client" with its plan (tab "Services & plan", option "Work is agreed:
-- start it now"). The client, its contacts, its repeating returns and its first
-- tasks are saved in ONE transaction: if any part is refused (e.g. a Pillar Two
-- service, which is on hold), nothing is saved.
--
-- The plan is worked out by lib/clients/plan.ts (legal deadlines from the tax
-- rules, the same way as "New task", accepting a proposal and the daily job).
--
-- Tasks go to the client's OWNER (chosen on the form), like the tasks an accepted
-- proposal creates. Staff can't assign work to someone else directly (a guard
-- trigger stops it), so, like accept_proposal, this runs with raised rights
-- (SECURITY DEFINER). It checks the caller is staff itself, writes only rows for
-- the new client, and ignores any assignee, stage, status or link in the plan:
-- every task starts at its tracker's first stage and goes to the owner.
-- The audit log and the updates feed still record the logged-in person.
-- =============================================================================

create or replace function public.create_client_with_plan(
  p_client jsonb,
  p_emirates_id_no text default null,
  p_passport_no text default null,
  p_contacts jsonb default '[]'::jsonb,
  p_plan jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_owner uuid;
  r jsonb;
  v_rec uuid;
  v_repeats integer := 0;
  v_tasks uuid[] := '{}';
begin
  if not public.is_staff() then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;

  v_id := public.create_client(p_client, p_emirates_id_no, p_passport_no, p_contacts);
  select owner_id into v_owner from public.clients where id = v_id;

  -- repeating returns: the daily job creates each period's task the day after it ends
  for r in select value from jsonb_array_elements(coalesce(p_plan -> 'recurrences', '[]'::jsonb)) loop
    insert into public.recurrences (client_id, service_id, frequency, anchor_date, next_run)
    values (v_id, (r ->> 'service_id')::uuid, r ->> 'frequency', (r ->> 'anchor_date')::date, (r ->> 'next_run')::date);
    v_repeats := v_repeats + 1;
  end loop;

  -- tasks: each one-off service, and a repeat's task for the period that has just ended
  for r in select value from jsonb_array_elements(coalesce(p_plan -> 'tasks', '[]'::jsonb)) loop
    v_rec := null;
    if coalesce((r ->> 'repeat')::boolean, false) then
      select id into v_rec from public.recurrences
      where client_id = v_id and service_id = (r ->> 'service_id')::uuid and active and archived_at is null;
    end if;
    v_tasks := v_tasks || public.create_task(
      (r - 'repeat' - 'client_id' - 'assignee_id' - 'recurrence_id' - 'copy_from_task_id' - 'stage' - 'status')
        || jsonb_build_object('client_id', v_id, 'assignee_id', coalesce(v_owner, auth.uid()))
        || case when v_rec is null then '{}'::jsonb else jsonb_build_object('recurrence_id', v_rec) end
    );
  end loop;

  return jsonb_build_object('client_id', v_id, 'tasks', to_jsonb(v_tasks), 'repeats', v_repeats);
end;
$$;

revoke execute on function public.create_client_with_plan(jsonb, text, text, jsonb, jsonb) from public, anon;
grant execute on function public.create_client_with_plan(jsonb, text, text, jsonb, jsonb) to authenticated;

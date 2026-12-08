-- =============================================================================
-- Phase 6: "On Accepted: create the tasks, set up the repeats ...".
--
-- Repeating returns become a repeat whose tasks the daily job creates the day
-- after each period ends. When the first period has ALREADY ended and its return
-- isn't due yet (e.g. a VAT quarter ended last month, return due on the 28th),
-- its task is now created on acceptance, instead of at the next morning's run.
-- The plan (lib/proposals/plan.ts) marks such a task with "repeat": true and its
-- period and deadline; it is linked to the repeat. If a task for that period already
-- exists (a repeat the client already had), no second one is made: an open one moves to
-- this proposal, like the repeat does.
-- =============================================================================

create or replace function public.accept_proposal(p_proposal_id uuid, p_plan jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_p public.proposals;
  v_owner uuid;
  r jsonb;
  v_rec uuid;
  v_task uuid;
  v_existing uuid;
  v_tasks uuid[] := '{}';
  v_invoices integer := 0;
begin
  if not public.is_staff() then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  select * into v_p from public.proposals where id = p_proposal_id for update;
  if v_p.id is null then
    raise exception 'Proposal not found.' using errcode = 'P0002';
  end if;
  if v_p.status <> 'sent' then
    raise exception 'Only a sent proposal can be accepted.' using errcode = '23514';
  end if;
  select owner_id into v_owner from public.clients where id = v_p.client_id;

  -- repeats (repeating returns): the daily job creates each period's task on time
  for r in select value from jsonb_array_elements(coalesce(p_plan -> 'recurrences', '[]'::jsonb)) loop
    select id into v_rec from public.recurrences
    where client_id = v_p.client_id and service_id = (r ->> 'service_id')::uuid and active and archived_at is null;
    if v_rec is null then
      insert into public.recurrences (client_id, service_id, frequency, anchor_date, next_run, proposal_line_id, created_by)
      values (v_p.client_id, (r ->> 'service_id')::uuid, r ->> 'frequency', (r ->> 'anchor_date')::date, (r ->> 'next_run')::date, (r ->> 'proposal_line_id')::uuid, auth.uid());
    else
      update public.recurrences set proposal_line_id = (r ->> 'proposal_line_id')::uuid where id = v_rec;
    end if;
  end loop;

  -- tasks: one per one-off line, and a repeat's first task when its period has ended
  for r in select value from jsonb_array_elements(coalesce(p_plan -> 'tasks', '[]'::jsonb)) loop
    v_rec := null;
    if coalesce((r ->> 'repeat')::boolean, false) then
      -- never a second task for the same period. Like the repeat (above), an existing task for
      -- it that is still open now belongs to this proposal; filed or finished work stays as it was.
      select id into v_existing from public.tasks
      where client_id = v_p.client_id and service_id = (r ->> 'service_id')::uuid
        and period_start = (r ->> 'period_start')::date and archived_at is null
      limit 1;
      if v_existing is not null then
        update public.tasks set proposal_line_id = (r ->> 'proposal_line_id')::uuid
        where id = v_existing and filed_at is null and status not in ('done', 'closed', 'skipped');
        continue;
      end if;
      select id into v_rec from public.recurrences
      where client_id = v_p.client_id and service_id = (r ->> 'service_id')::uuid and active and archived_at is null;
    end if;
    v_task := public.create_task(
      (r - 'repeat' - 'hold_until_paid' - 'proposal_line_id')
        || jsonb_build_object('client_id', v_p.client_id, 'assignee_id', coalesce(v_owner, auth.uid()))
        || case when v_rec is null then '{}'::jsonb else jsonb_build_object('recurrence_id', v_rec) end
    );
    update public.tasks
    set proposal_line_id = (r ->> 'proposal_line_id')::uuid,
        hold_until_paid = coalesce((r ->> 'hold_until_paid')::boolean, false)
    where id = v_task;
    v_tasks := v_tasks || v_task;
  end loop;

  -- invoice records, according to the payment term (raised later, when due)
  for r in select value from jsonb_array_elements(coalesce(p_plan -> 'invoices', '[]'::jsonb)) loop
    insert into public.invoices (proposal_id, proposal_line_id, client_id, description, trigger_event, raise_from, date_of_supply,
                                 vat_rate_bp, amount_fils, vat_fils, total_fils, share_bp, status)
    values (p_proposal_id, (public.nullif_blank(r ->> 'proposal_line_id'))::uuid, v_p.client_id, r ->> 'description', r ->> 'trigger_event',
            (public.nullif_blank(r ->> 'raise_from'))::date, (public.nullif_blank(r ->> 'raise_from'))::date,
            v_p.vat_rate_bp, (r ->> 'amount_fils')::bigint, public.vat_half_up((r ->> 'amount_fils')::bigint, v_p.vat_rate_bp),
            (r ->> 'amount_fils')::bigint + public.vat_half_up((r ->> 'amount_fils')::bigint, v_p.vat_rate_bp),
            coalesce((r ->> 'share_bp')::integer, 10000), 'to_raise');
    v_invoices := v_invoices + 1;
  end loop;

  update public.proposals
  set status = 'accepted', accepted_at = now(),
      next_retainer_date = (public.nullif_blank(p_plan ->> 'next_retainer_date'))::date
  where id = p_proposal_id;

  return jsonb_build_object('tasks', to_jsonb(v_tasks), 'invoices', v_invoices);
end;
$$;

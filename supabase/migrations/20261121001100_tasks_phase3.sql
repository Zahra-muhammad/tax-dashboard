-- =============================================================================
-- Phase 3: tasks. Creating a task (with its checklist), moving stages,
-- reviewer sign-off, skipping a period and stopping a repeat. Each runs in one
-- transaction and as the logged-in person (Row Level Security applies).
-- =============================================================================

-- When the draft was sent to the client for approval (starts the 2nd half of a 50/50 fee).
alter table public.tasks add column draft_sent_at timestamptz;

-- Creates a task and copies the service's checklist (or the previous period's
-- checklist and notes, for repeating work).
create or replace function public.create_task(p jsonb)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid;
  v_service uuid := (p ->> 'service_id')::uuid;
  v_stage text;
  v_copy_from uuid := (public.nullif_blank(p ->> 'copy_from_task_id'))::uuid;
  v_notes text := public.nullif_blank(p ->> 'notes');
begin
  select t.stages[1] into v_stage
  from public.services s join public.tracker_types t on t.id = s.tracker_type_id
  where s.id = v_service;
  if v_stage is null then
    raise exception 'Unknown service.' using errcode = 'P0002';
  end if;

  if v_copy_from is not null and v_notes is null then
    select notes into v_notes from public.tasks where id = v_copy_from;
  end if;

  insert into public.tasks (
    client_id, service_id, period_label, period_start, period_end, event_date, stage, status,
    assignee_id, reviewer_id, legal_deadline, legal_deadline_source, legal_deadline_rule_key,
    expected_end, started_at, recurrence_id, notes, fta_reference
  ) values (
    (p ->> 'client_id')::uuid,
    v_service,
    public.nullif_blank(p ->> 'period_label'),
    (public.nullif_blank(p ->> 'period_start'))::date,
    (public.nullif_blank(p ->> 'period_end'))::date,
    (public.nullif_blank(p ->> 'event_date'))::date,
    coalesce(public.nullif_blank(p ->> 'stage'), v_stage),
    coalesce(public.nullif_blank(p ->> 'status'), 'open'),
    (public.nullif_blank(p ->> 'assignee_id'))::uuid,
    (public.nullif_blank(p ->> 'reviewer_id'))::uuid,
    (public.nullif_blank(p ->> 'legal_deadline'))::date,
    coalesce(public.nullif_blank(p ->> 'legal_deadline_source'), 'none'),
    public.nullif_blank(p ->> 'legal_deadline_rule_key'),
    (public.nullif_blank(p ->> 'expected_end'))::date,
    coalesce((public.nullif_blank(p ->> 'started_at'))::date, public.dubai_today()),
    (public.nullif_blank(p ->> 'recurrence_id'))::uuid,
    v_notes,
    public.nullif_blank(p ->> 'fta_reference')
  )
  returning id into v_id;

  if v_copy_from is not null then
    -- the previous period's checklist (labels and order), all un-ticked
    insert into public.task_checklist (task_id, checklist_item_id, kind, label, required, sort_order)
    select v_id, checklist_item_id, kind, label, required, sort_order
    from public.task_checklist
    where task_id = v_copy_from and archived_at is null;
  else
    insert into public.task_checklist (task_id, checklist_item_id, kind, label, required, sort_order)
    select v_id, i.id, i.kind, i.label, i.required, i.sort_order
    from public.service_checklist_items i
    where i.service_id = v_service and i.archived_at is null;
  end if;

  return v_id;
end;
$$;

-- Moves a task to a stage. Going backwards needs a reason (kept as a comment).
create or replace function public.move_task_stage(p_task_id uuid, p_stage text, p_reason text default null)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_task public.tasks;
  v_stages text[];
  v_tracker text;
  v_from integer;
  v_to integer;
  v_status text;
begin
  select * into v_task from public.tasks where id = p_task_id;
  if v_task.id is null then
    raise exception 'Task not found.' using errcode = 'P0002';
  end if;
  select t.stages, t.code into v_stages, v_tracker
  from public.services s join public.tracker_types t on t.id = s.tracker_type_id
  where s.id = v_task.service_id;

  v_from := array_position(v_stages, v_task.stage);
  v_to := array_position(v_stages, p_stage);
  if v_to is null then
    raise exception 'Stage "%" is not a stage of this service''s tracker.', p_stage using errcode = '23514';
  end if;
  if v_to = v_from then
    return;
  end if;
  if v_to < v_from and length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Moving a task back needs a reason.' using errcode = '23514';
  end if;

  v_status := case
    when v_to = cardinality(v_stages) and v_tracker = 'advisory' then 'closed'
    when v_to = cardinality(v_stages) then 'done'
    when p_stage in ('Submitted', 'FTA query', 'With FTA', 'FTA review') then 'with_fta'
    when v_task.status = 'waiting_on_client' and v_to <= 1 then 'waiting_on_client'
    else 'open'
  end;

  update public.tasks
  set stage = p_stage,
      status = v_status,
      last_update_at = now(),
      filed_at = case when p_stage = 'Filed' then now() else filed_at end,
      closed_at = case when v_status = 'closed' then now() else closed_at end
  where id = p_task_id;

  if v_to < v_from then
    insert into public.task_comments (task_id, user_id, body)
    values (p_task_id, auth.uid(), format('Moved back from "%s" to "%s": %s', v_task.stage, p_stage, trim(p_reason)));
  end if;
end;
$$;

-- The reviewer (or the Head / Admin) signs off a task before it can be filed.
create or replace function public.sign_off_task(p_task_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_task public.tasks;
begin
  select * into v_task from public.tasks where id = p_task_id;
  if v_task.id is null then
    raise exception 'Task not found.' using errcode = 'P0002';
  end if;
  if not (auth.uid() = v_task.reviewer_id or public.is_head_or_admin()) then
    raise exception 'Only the task''s reviewer (or the Head of department) can sign it off.' using errcode = '42501';
  end if;
  if auth.uid() = v_task.assignee_id and not public.is_head_or_admin() then
    raise exception 'You can''t sign off your own work.' using errcode = '42501';
  end if;
  update public.tasks set reviewer_signed_off_by = auth.uid(), reviewer_signed_off_at = now(), last_update_at = now() where id = p_task_id;
end;
$$;

-- Nothing is marked Filed without the reviewer's sign-off; a filed task is read-only.
create or replace function public.guard_task_filing()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.stage = 'Filed' and old.stage is distinct from 'Filed' and new.reviewer_signed_off_at is null then
    raise exception 'This can''t be marked Filed until the reviewer has signed it off.' using errcode = '23514';
  end if;
  -- a sign-off is cleared if the work moves back before filing
  if old.filed_at is not null then
    if new.client_id is distinct from old.client_id
       or new.service_id is distinct from old.service_id
       or new.period_start is distinct from old.period_start
       or new.period_end is distinct from old.period_end
       or new.legal_deadline is distinct from old.legal_deadline
       or new.stage is distinct from old.stage
       or new.reviewer_signed_off_at is distinct from old.reviewer_signed_off_at then
      raise exception 'A filed return is read-only. Create a new task for a correction.' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

create trigger tasks_guard_filing
  before update on public.tasks
  for each row execute function public.guard_task_filing();

-- Ticking the checklist or commenting counts as an update on the task.
create or replace function public.touch_task()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.tasks set last_update_at = now() where id = new.task_id and filed_at is null;
  return null;
end;
$$;

create trigger task_checklist_touch after update on public.task_checklist
  for each row execute function public.touch_task();
create trigger task_comments_touch after insert on public.task_comments
  for each row execute function public.touch_task();

-- Skip one period (with a reason).
create or replace function public.skip_task(p_task_id uuid, p_reason text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Skipping a period needs a reason.' using errcode = '23514';
  end if;
  update public.tasks set status = 'skipped', skip_reason = trim(p_reason), last_update_at = now() where id = p_task_id and filed_at is null;
  if not found then
    raise exception 'This task can''t be skipped.' using errcode = 'P0002';
  end if;
end;
$$;

-- Stop a repeat (with a reason). No new periods are created after this.
create or replace function public.stop_recurrence(p_recurrence_id uuid, p_reason text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Stopping a repeat needs a reason.' using errcode = '23514';
  end if;
  update public.recurrences
  set active = false, stopped_reason = trim(p_reason), stopped_by = auth.uid(), stopped_at = now()
  where id = p_recurrence_id and active;
  if not found then
    raise exception 'This repeat is already stopped.' using errcode = 'P0002';
  end if;
end;
$$;

-- History of a task: the task, its checklist, comments and calculations.
create or replace function public.task_history(p_task_id uuid)
returns setof public.audit_log
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_staff() then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  return query
    select a.* from public.audit_log a
    where (a.entity = 'tasks' and a.entity_id = p_task_id)
       or a.entity_id in (
         select id from public.task_checklist where task_id = p_task_id
         union all select id from public.task_comments where task_id = p_task_id
         union all select id from public.calculations where task_id = p_task_id
       )
    order by a.at desc
    limit 300;
end;
$$;

grant execute on function
  public.create_task(jsonb),
  public.move_task_stage(uuid, text, text),
  public.sign_off_task(uuid),
  public.skip_task(uuid, text),
  public.stop_recurrence(uuid, text),
  public.task_history(uuid)
to authenticated;

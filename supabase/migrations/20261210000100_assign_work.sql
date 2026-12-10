-- =============================================================================
-- Assign work at any time (Head of department and Admin).
--
-- Builds on what was there: reassign_tasks() (Team panel), the audit log's "reassign"
-- entry and the updates feed. New: a finish-by date and a priority on each task, and one
-- function, assign_tasks(), that every Assign / Reassign button uses.
--
--   * due_on is FinApt's own finish-by date. It never changes the legal deadline.
--   * Staff can't assign other people's work: refused here, in the database, three ways
--     (the function, the write guard and the insert policy), not just by hiding buttons.
-- =============================================================================

alter table public.tasks
  add column due_on date,
  add column priority text not null default 'normal' check (priority in ('normal', 'high', 'urgent'));

comment on column public.tasks.due_on is 'FinApt''s own finish-by date, set when the work is assigned. Never the legal deadline.';
comment on column public.tasks.priority is 'normal, high or urgent: set by the Head or an Admin when the work is assigned.';

-- ---------------------------------------------------------------------------
-- Staff can't give work to someone else, or change what the Head asked for
-- ---------------------------------------------------------------------------
create or replace function public.guard_task_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user = 'authenticated' and not public.is_head_or_admin() then
    if tg_op = 'INSERT' then
      if new.assignee_id is not null and new.assignee_id <> auth.uid() then
        raise exception 'Only the Head of department or an Admin can assign work to someone else.' using errcode = '42501';
      end if;
    else
      if new.assignee_id is distinct from old.assignee_id or new.reviewer_id is distinct from old.reviewer_id then
        raise exception 'Only the Head of department or an Admin can reassign work.' using errcode = '42501';
      end if;
      if new.due_on is distinct from old.due_on or new.priority is distinct from old.priority then
        raise exception 'Only the Head of department or an Admin can change the finish-by date or the priority.' using errcode = '42501';
      end if;
    end if;
  end if;
  return new;
end;
$$;

-- the same rule in the row level security policy: a new task is yours, or nobody's yet
drop policy tasks_insert on public.tasks;
create policy tasks_insert on public.tasks
  for insert to authenticated
  with check (
    (select public.is_staff())
    and ((select public.is_head_or_admin()) or assignee_id is null or assignee_id = (select auth.uid()))
  );

-- ---------------------------------------------------------------------------
-- Assign one or many tasks to one person
-- ---------------------------------------------------------------------------
-- p_due_on / p_priority: null = leave each task's own. p_clear_due = take the finish-by date off.
-- Returns how many tasks changed. All or nothing: one task that can't be assigned stops the batch.
create or replace function public.assign_tasks(
  p_task_ids uuid[],
  p_assignee uuid,
  p_due_on date default null,
  p_clear_due boolean default false,
  p_priority text default null,
  p_note text default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_ids uuid[];
  v_moved uuid[];     -- tasks that get a new person
  v_changed integer;
  v_told integer;
  v_one uuid;
  v_title text;
  v_body text;
begin
  if not public.is_head_or_admin() then
    raise exception 'Only the Head of department or an Admin can assign work.' using errcode = '42501';
  end if;
  select array_agg(distinct x) into v_ids from unnest(p_task_ids) as x where x is not null;
  if v_ids is null then
    raise exception 'Choose at least one task.' using errcode = '22023';
  end if;
  select full_name into v_name from public.profiles where id = p_assignee and active and archived_at is null;
  if v_name is null then
    raise exception 'Choose an active staff member.' using errcode = '22023';
  end if;
  if p_priority is not null and p_priority not in ('normal', 'high', 'urgent') then
    raise exception 'Choose Normal, High or Urgent.' using errcode = '22023';
  end if;
  if p_due_on is not null and p_due_on < public.dubai_today() then
    raise exception 'The finish-by date can''t be in the past.' using errcode = '22023';
  end if;

  -- lock the rows, so two people assigning the same work at the same moment don't mix
  perform 1 from public.tasks where id = any (v_ids) order by id for update;
  if (select count(*) from public.tasks where id = any (v_ids)) <> cardinality(v_ids) then
    raise exception 'Some of these tasks can''t be found. Refresh the page and try again.' using errcode = 'P0002';
  end if;
  if exists (
    select 1 from public.tasks
    where id = any (v_ids) and (archived_at is not null or filed_at is not null or status in ('done', 'closed', 'skipped'))
  ) then
    raise exception 'Only open tasks can be reassigned. Filed and finished tasks stay with the person who did them.' using errcode = '23514';
  end if;

  select coalesce(array_agg(id), '{}') into v_moved from public.tasks where id = any (v_ids) and assignee_id is distinct from p_assignee;

  -- the note is kept on each task, next to the history entry the audit log writes by itself
  if v_note is not null then
    insert into public.task_comments (task_id, user_id, body)
    select id, auth.uid(),
           format(case when not (id = any (v_moved)) then 'Note for %s: %s' when assignee_id is null then 'Assigned to %s: %s' else 'Reassigned to %s: %s' end, v_name, v_note)
    from public.tasks where id = any (v_ids);
  end if;

  perform set_config('app.bulk_reassign', 'on', true);
  update public.tasks t
  set assignee_id = p_assignee,
      due_on = case when p_clear_due then null else coalesce(p_due_on, t.due_on) end,
      priority = coalesce(p_priority, t.priority),
      last_update_at = now()
  where t.id = any (v_ids)
    and (
      t.assignee_id is distinct from p_assignee
      or t.due_on is distinct from (case when p_clear_due then null else coalesce(p_due_on, t.due_on) end)
      or t.priority is distinct from coalesce(p_priority, t.priority)
    );
  get diagnostics v_changed = row_count;
  perform set_config('app.bulk_reassign', 'off', true);

  -- one entry in the person's updates for the whole batch, never to the person who did it
  if (v_changed > 0 or v_note is not null) and p_assignee is distinct from auth.uid() then
    v_body := nullif(concat_ws(' · ',
      'Finish by ' || to_char(p_due_on, 'FMDD Mon YYYY'),
      case p_priority when 'high' then 'High priority' when 'urgent' then 'Urgent' end,
      v_note), '');
    if cardinality(v_moved) > 0 then
      v_told := cardinality(v_moved);
      v_one := v_moved[1];
      v_title := case when v_told = 1 then public.task_label(v_one) || ' assigned to you' else v_told || ' tasks assigned to you' end;
    else
      v_told := cardinality(v_ids);
      v_one := v_ids[1];
      v_title := case when v_told = 1 then 'Changed: ' || public.task_label(v_one) else 'Changed: ' || v_told || ' of your tasks' end;
    end if;
    insert into public.notifications (user_id, kind, title, body, link)
    values (p_assignee, 'assigned', v_title, v_body, case when v_told = 1 then '/tasks/' || v_one else '/my-work' end);
  end if;

  return greatest(v_changed, case when v_note is not null then cardinality(v_ids) else 0 end);
end;
$$;

revoke execute on function public.assign_tasks(uuid[], uuid, date, boolean, text, text) from public, anon;
grant execute on function public.assign_tasks(uuid[], uuid, date, boolean, text, text) to authenticated;

-- the Team panel's first version stays for the app that is live until the next deploy: same rules, one place
create or replace function public.reassign_tasks(p_task_ids uuid[], p_assignee uuid, p_note text default null)
returns integer
language sql
security definer
set search_path = ''
as $$
  select public.assign_tasks(p_task_ids, p_assignee, null, false, null, p_note);
$$;

revoke execute on function public.reassign_tasks(uuid[], uuid, text) from public, anon;
grant execute on function public.reassign_tasks(uuid[], uuid, text) to authenticated;

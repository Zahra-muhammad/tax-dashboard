-- =============================================================================
-- Phase 5: the dashboard's updates feed. The brief lists: new repeating tasks,
-- stage changes, documents received, approvals, rule changes and work assigned
-- to you. New repeating tasks (daily job) and approvals (proposals) already
-- write to `notifications`; these triggers add the rest, so no screen or API
-- call can skip them (the same way the audit log works).
--
-- Rules for every entry:
--   * only for something a person did (no entry when the daily job, the seed or a
--     migration makes the change: the job writes its own entries);
--   * never to the person who did it.
-- =============================================================================

create or replace function public.feed_notify(p_user uuid, p_kind text, p_title text, p_body text, p_link text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := public.request_uid();
begin
  if v_actor is null then
    return;
  end if;
  if p_user is not null and p_user = v_actor then
    return;
  end if;
  insert into public.notifications (user_id, kind, title, body, link) values (p_user, p_kind, p_title, p_body, p_link);
end;
$$;

revoke execute on function public.feed_notify(uuid, text, text, text, text) from public, anon, authenticated;

-- "Service: Client" for a task
create or replace function public.task_label(p_task_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select s.short_name || ': ' || c.legal_name
  from public.tasks t join public.services s on s.id = t.service_id join public.clients c on c.id = t.client_id
  where t.id = p_task_id
$$;

revoke execute on function public.task_label(uuid) from public, anon, authenticated;

-- work assigned to you (a new task, or a change of assignee)
create or replace function public.feed_task_assigned()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.assignee_id is null then
    return null;
  end if;
  if tg_op = 'UPDATE' and new.assignee_id is not distinct from old.assignee_id then
    return null;
  end if;
  -- "Reassign" on the Team page sends one summary for the whole batch instead
  if current_setting('app.bulk_reassign', true) = 'on' then
    return null;
  end if;
  perform public.feed_notify(new.assignee_id, 'assigned', public.task_label(new.id) || ' assigned to you', new.period_label, '/tasks/' || new.id);
  return null;
end;
$$;

create trigger tasks_feed_assigned
  after insert or update of assignee_id on public.tasks
  for each row execute function public.feed_task_assigned();

-- stage changes: the assignee and the reviewer hear about it
create or replace function public.feed_task_stage()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_title text;
begin
  if new.stage is not distinct from old.stage then
    return null;
  end if;
  v_title := public.task_label(new.id) || ' moved to ' || new.stage;
  if new.assignee_id is not null then
    perform public.feed_notify(new.assignee_id, 'stage_change', v_title, new.period_label, '/tasks/' || new.id);
  end if;
  if new.reviewer_id is not null and new.reviewer_id is distinct from new.assignee_id then
    perform public.feed_notify(new.reviewer_id, 'stage_change', v_title, new.period_label, '/tasks/' || new.id);
  end if;
  return null;
end;
$$;

create trigger tasks_feed_stage
  after update of stage on public.tasks
  for each row execute function public.feed_task_stage();

-- documents received: a checklist item ticked as received tells the assignee
create or replace function public.feed_document_received()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_assignee uuid;
begin
  if not (new.received and not coalesce(old.received, false)) then
    return null;
  end if;
  select assignee_id into v_assignee from public.tasks where id = new.task_id;
  if v_assignee is not null then
    perform public.feed_notify(v_assignee, 'documents_received', 'Received: ' || new.label, public.task_label(new.task_id), '/tasks/' || new.task_id);
  end if;
  return null;
end;
$$;

create trigger task_checklist_feed_received
  after update of received on public.task_checklist
  for each row execute function public.feed_document_received();

-- rule changes: a new version of a tax rule, or the tax team's confirmation, for everyone
create or replace function public.feed_rule_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform public.feed_notify(null, 'rule_change', 'Tax rule updated: ' || new.name, 'New version in force from ' || to_char(new.effective_from, 'DD Mon YYYY'), '/settings/rules');
  elsif new.confirmed_by_tax_team and not old.confirmed_by_tax_team then
    perform public.feed_notify(null, 'rule_confirmed', 'Tax rule confirmed: ' || new.name, 'Confirmed by the tax team', '/settings/rules');
  end if;
  return null;
end;
$$;

create trigger tax_rules_feed_change
  after insert or update of confirmed_by_tax_team on public.tax_rules
  for each row execute function public.feed_rule_change();

-- "Reassign" keeps its single summary entry (the trigger above stays quiet for the batch)
create or replace function public.reassign_tasks(p_task_ids uuid[], p_assignee uuid, p_note text default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
  v_name text;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  if not public.is_head_or_admin() then
    raise exception 'Only the Head of department or an Admin can reassign work.' using errcode = '42501';
  end if;
  if p_task_ids is null or cardinality(p_task_ids) = 0 then
    raise exception 'Choose at least one task.' using errcode = '22023';
  end if;
  select full_name into v_name from public.profiles where id = p_assignee and active;
  if v_name is null then
    raise exception 'Choose an active staff member.' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.tasks
    where id = any (p_task_ids) and (archived_at is not null or filed_at is not null or status in ('done', 'closed', 'skipped'))
  ) then
    raise exception 'Only open tasks can be reassigned. Filed and finished tasks stay with the person who did them.' using errcode = '23514';
  end if;

  -- a note, if given, is kept on each task
  if v_note is not null then
    insert into public.task_comments (task_id, user_id, body)
    select id, auth.uid(), format('Reassigned to %s: %s', v_name, v_note)
    from public.tasks where id = any (p_task_ids) and assignee_id is distinct from p_assignee;
  end if;

  perform set_config('app.bulk_reassign', 'on', true);
  update public.tasks set assignee_id = p_assignee, last_update_at = now()
  where id = any (p_task_ids) and assignee_id is distinct from p_assignee;
  get diagnostics v_count = row_count;
  perform set_config('app.bulk_reassign', 'off', true);

  if v_count > 0 and p_assignee is distinct from auth.uid() then
    insert into public.notifications (user_id, kind, title, body, link)
    values (p_assignee, 'assigned',
            case when v_count = 1 then '1 task assigned to you' else v_count || ' tasks assigned to you' end,
            v_note, '/my-work');
  end if;
  return v_count;
end;
$$;

revoke execute on function public.reassign_tasks(uuid[], uuid, text) from public, anon;
grant execute on function public.reassign_tasks(uuid[], uuid, text) to authenticated;

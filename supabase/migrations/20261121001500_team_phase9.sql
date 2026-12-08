-- =============================================================================
-- Phase 9: Team panel. Bulk reassignment (Head and Admin only).
-- Each task's change is written to the audit log as "reassign" (by the audit
-- trigger), so it shows in the task's History. The new owner gets one
-- notification for the batch.
-- =============================================================================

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

  update public.tasks set assignee_id = p_assignee, last_update_at = now()
  where id = any (p_task_ids) and assignee_id is distinct from p_assignee;
  get diagnostics v_count = row_count;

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

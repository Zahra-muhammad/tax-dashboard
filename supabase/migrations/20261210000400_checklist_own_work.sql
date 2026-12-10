-- =============================================================================
-- A task's checklist belongs to the person doing the work (user, 10 Dec 2026).
--
--   * Only the person the task is assigned to ticks it, adds to it or changes it.
--     The Head of department and an Admin can too, as everywhere.
--   * A task nobody has yet: any staff member can, so nothing is stuck.
--   * Everybody on the staff still SEES every checklist (the select policy is unchanged).
--
-- Enforced here, in the write guard (clear message) and in the policies, not just on screen.
-- =============================================================================

create or replace function public.can_change_checklist(p_task_id uuid)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select (select public.is_head_or_admin())
      or exists (
        select 1 from public.tasks t
        where t.id = p_task_id
          and (t.assignee_id is null or t.assignee_id = (select auth.uid()))
      )
$$;
revoke execute on function public.can_change_checklist(uuid) from public, anon;
grant execute on function public.can_change_checklist(uuid) to authenticated;

create or replace function public.guard_checklist_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- only people using the app: the daily job and our own functions copy checklists for everyone
  if current_user = 'authenticated' then
    if tg_op = 'UPDATE' and new.task_id is distinct from old.task_id then
      raise exception 'A checklist item can''t move to another task.' using errcode = '42501';
    end if;
    if not public.can_change_checklist(new.task_id) then
      raise exception 'Only the person this work is assigned to can change its checklist.' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

create trigger task_checklist_guard_owner
  before insert or update on public.task_checklist
  for each row execute function public.guard_checklist_write();

drop policy task_checklist_insert on public.task_checklist;
create policy task_checklist_insert on public.task_checklist
  for insert to authenticated
  with check ((select public.is_staff()) and public.can_change_checklist(task_id));

-- "using" stays open to all staff, so a refused change gets the message above and not silence
drop policy task_checklist_update on public.task_checklist;
create policy task_checklist_update on public.task_checklist
  for update to authenticated
  using ((select public.is_staff()))
  with check ((select public.is_staff()) and public.can_change_checklist(task_id));

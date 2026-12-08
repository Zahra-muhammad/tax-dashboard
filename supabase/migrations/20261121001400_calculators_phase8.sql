-- =============================================================================
-- Phase 8: calculators. Staff stay in control, with safeguards:
--  * every change from the suggestion needs a reason (check constraint, Phase 1)
--  * who changed a line is recorded automatically
--  * manual lines need the reviewer's approval
--  * the reviewer can't be the preparer; approval makes the calculation read-only
--    (Phase 1 trigger) and signs off the task, so it can be marked Filed
-- =============================================================================

-- VAT lines carry more than an amount: side, invoice number, date, counterparty,
-- TRN and the VAT amount. CT lines keep the trial balance row number here.
alter table public.calculation_lines add column details jsonb not null default '{}'::jsonb;

create or replace function public.stamp_calculation_line()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- figures read from the client's file can't be changed: exclude the line and
  -- add a manual one (with a reason) instead, so the trail stays clear
  if tg_op = 'UPDATE' and old.source = 'auto'
     and (new.amount_fils is distinct from old.amount_fils or new.details is distinct from old.details or new.source is distinct from old.source) then
    raise exception 'Figures from the uploaded file can''t be edited. Exclude the line and add a manual line instead.' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' then
    if new.source = 'manual' then
      new.edited_by := coalesce(auth.uid(), new.edited_by);
      new.reviewer_approved_by := null;
    end if;
  elsif new.final_treatment is distinct from old.final_treatment
     or new.excluded is distinct from old.excluded
     or new.amount_fils is distinct from old.amount_fils then
    new.edited_by := coalesce(auth.uid(), new.edited_by);
    if new.source = 'manual' then
      new.reviewer_approved_by := null; -- a changed manual line needs approving again
    end if;
  end if;
  -- only the approval function may set the reviewer's approval
  if current_user = 'authenticated' and new.reviewer_approved_by is distinct from (case when tg_op = 'UPDATE' then old.reviewer_approved_by else null end)
     and new.reviewer_approved_by is not null then
    raise exception 'Use "Approve line" to approve a manual line.' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger calculation_lines_stamp
  before insert or update on public.calculation_lines
  for each row execute function public.stamp_calculation_line();

-- Only the functions below change a calculation's status and reviewer.
create or replace function public.guard_calculation_status()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user = 'authenticated'
     and (new.status is distinct from old.status or new.reviewed_by is distinct from old.reviewed_by or new.reviewed_at is distinct from old.reviewed_at) then
    raise exception 'Use "Send for review" and "Approve" to change a calculation''s status.' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger calculations_guard_status
  before update on public.calculations
  for each row execute function public.guard_calculation_status();

create or replace function public.is_task_reviewer(p_task_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_head_or_admin() or exists (select 1 from public.tasks where id = p_task_id and reviewer_id = auth.uid())
$$;

create or replace function public.submit_calculation(p_calculation_id uuid, p_result jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_staff() then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  update public.calculations set status = 'in_review', result_json = p_result
  where id = p_calculation_id and status = 'draft';
  if not found then
    raise exception 'Only a draft calculation can be sent for review.' using errcode = '23514';
  end if;
end;
$$;

create or replace function public.reopen_calculation(p_calculation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_staff() then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  update public.calculations set status = 'draft' where id = p_calculation_id and status = 'in_review';
  if not found then
    raise exception 'Only a calculation in review can be sent back to draft.' using errcode = '23514';
  end if;
end;
$$;

create or replace function public.approve_calculation_line(p_line_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_line public.calculation_lines;
  v_task uuid;
begin
  select * into v_line from public.calculation_lines where id = p_line_id;
  select task_id into v_task from public.calculations where id = v_line.calculation_id;
  if v_line.id is null then
    raise exception 'Line not found.' using errcode = 'P0002';
  end if;
  if not public.is_task_reviewer(v_task) then
    raise exception 'Only the task''s reviewer (or the Head of department) can approve manual lines.' using errcode = '42501';
  end if;
  if v_line.edited_by = auth.uid() then
    raise exception 'You can''t approve a line you added or changed yourself.' using errcode = '42501';
  end if;
  update public.calculation_lines set reviewer_approved_by = auth.uid() where id = p_line_id;
end;
$$;

create or replace function public.approve_calculation(p_calculation_id uuid, p_result jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_calc public.calculations;
begin
  select * into v_calc from public.calculations where id = p_calculation_id for update;
  if v_calc.id is null then
    raise exception 'Calculation not found.' using errcode = 'P0002';
  end if;
  if v_calc.status <> 'in_review' then
    raise exception 'Send the calculation for review first.' using errcode = '23514';
  end if;
  if not public.is_task_reviewer(v_calc.task_id) then
    raise exception 'Only the task''s reviewer (or the Head of department) can approve it.' using errcode = '42501';
  end if;
  if v_calc.prepared_by = auth.uid() then
    raise exception 'The reviewer must be a different person from the preparer.' using errcode = '42501';
  end if;
  if exists (select 1 from public.calculation_lines where calculation_id = p_calculation_id and source = 'manual' and not excluded and archived_at is null and reviewer_approved_by is null) then
    raise exception 'Approve every manual line first.' using errcode = '23514';
  end if;
  update public.calculations
  set status = 'approved', reviewed_by = auth.uid(), reviewed_at = now(), result_json = p_result
  where id = p_calculation_id;
  -- the reviewer's sign-off on the work (needed before it can be marked Filed),
  -- with the same rule as "Sign off": nobody signs off their own task
  update public.tasks set reviewer_signed_off_by = auth.uid(), reviewer_signed_off_at = now(), last_update_at = now()
  where id = v_calc.task_id and filed_at is null
    and (assignee_id is distinct from auth.uid() or public.is_head_or_admin());
end;
$$;

-- Saves a new calculation and its lines in one go (all or nothing).
create or replace function public.create_calculation(p_task_id uuid, p_type text, p_file_path text, p_elections jsonb, p_lines jsonb)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid;
begin
  insert into public.calculations (task_id, type, input_file_path, elections)
  values (p_task_id, p_type, p_file_path, coalesce(p_elections, '{}'::jsonb))
  returning id into v_id;
  insert into public.calculation_lines (calculation_id, account, label, amount_fils, suggested_treatment, final_treatment, source, edit_reason, details, sort_order)
  select v_id, l.account, l.label, l.amount_fils, l.suggested_treatment, coalesce(l.final_treatment, l.suggested_treatment), 'auto',
         l.edit_reason, coalesce(l.details, '{}'::jsonb), l.sort_order
  from jsonb_to_recordset(p_lines) as l(account text, label text, amount_fils bigint, suggested_treatment text, final_treatment text, edit_reason text, details jsonb, sort_order integer);
  return v_id;
end;
$$;

grant execute on function
  public.is_task_reviewer(uuid),
  public.submit_calculation(uuid, jsonb),
  public.reopen_calculation(uuid),
  public.approve_calculation_line(uuid),
  public.approve_calculation(uuid, jsonb),
  public.create_calculation(uuid, text, text, jsonb, jsonb)
to authenticated;

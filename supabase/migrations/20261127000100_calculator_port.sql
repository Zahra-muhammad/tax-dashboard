-- =============================================================================
-- Phase 8: the calculator from calculator/ brought into the app.
--
-- 1. tax_rules: a reference status, and the 16 numbers only the calculator used
--    (approved by the user on 26 Nov 2026: values unchanged, not yet confirmed by
--    the tax team, every reference to be checked; the waiver period has no
--    reference yet). Late filing keeps both rules, each with its dates: the older
--    monthly amounts up to 13 April 2026, Cabinet Decision 129/2025 from 14 April 2026.
-- 2. calculations: one row per saved VERSION, holding the calculator's whole
--    workspace, the client, the input documents and the reviewer's comment.
-- 3. Save, send for review, send back, approve. A calculation is only changed
--    through these functions. An approved version is read-only; a change saves a
--    new version and the old one becomes "superseded".
-- 4. A CT or VAT return can't be marked Filed until its latest calculation is
--    approved by the reviewer.
-- =============================================================================

-- 1. tax_rules --------------------------------------------------------------------

alter table public.tax_rules
  add column reference_status text not null default 'stated'
  check (reference_status in ('stated', 'check_reference', 'source_missing'));

-- only a rule flagged "source missing" may have no legal reference yet
alter table public.tax_rules
  add constraint tax_rules_reference_present
  check (reference_status = 'source_missing' or length(trim(legal_reference)) > 0);

-- once someone fills in the missing reference, it still has to be checked
create or replace function public.tax_rule_reference_status()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.reference_status = 'source_missing' and length(trim(coalesce(new.legal_reference, ''))) > 0 then
    new.reference_status := 'check_reference';
  end if;
  return new;
end;
$$;

create trigger tax_rules_reference_status
  before insert or update on public.tax_rules
  for each row execute function public.tax_rule_reference_status();

insert into public.tax_rules (key, category, name, value, unit, explanation, legal_reference, source_url, effective_from, effective_to, reference_status) values
  ('ct.losses.valid_from_period_start', 'CT', 'Tax losses: allowed from tax periods starting on', '2023-06-01', 'date',
   'Losses from tax periods that started before this date can''t be used. Used by the calculator.',
   'Federal Decree-Law No. 47 of 2022, Art. 69/70', 'https://tax.gov.ae/en/legislation.aspx', '2023-06-01', null, 'check_reference'),
  ('ct.losses.ownership_continuity_share', 'CT', 'Tax losses: common ownership that must continue', '5000', 'basis_points',
   'At least 50% common ownership must continue to use losses (or the same business is carried on).',
   'Federal Decree-Law No. 47 of 2022, Art. 39', 'https://tax.gov.ae/en/legislation.aspx', '2023-06-01', null, 'check_reference'),
  ('tp.connected_person.disclosure_threshold', 'TP', 'Connected persons schedule: payments to one connected person above', '50000000', 'fils',
   'Payments to a connected person above AED 500,000 in the period are disclosed in the return.',
   'Federal Decree-Law No. 47 of 2022, Art. 36; Ministerial Decision No. 97 of 2023; FTA Corporate Tax Returns Guide (Nov 2024)', 'https://tax.gov.ae/en/legislation.aspx', '2023-06-01', null, 'check_reference'),
  ('tp.related_party_schedule.total_threshold', 'TP', 'Related-party schedule: needed when related-party transactions exceed', '4000000000', 'fils',
   'A related-party transactions schedule is filed with the return when they exceed AED 40,000,000.',
   'FTA Corporate Tax Returns Guide (Nov 2024)', 'https://tax.gov.ae/en/legislation.aspx', '2023-06-01', null, 'check_reference'),
  ('tp.related_party_schedule.category_threshold', 'TP', 'Related-party schedule: list each transaction category above', '400000000', 'fils',
   'Each category of related-party transactions above AED 4,000,000 is listed in the schedule.',
   'FTA Corporate Tax Returns Guide (Nov 2024)', 'https://tax.gov.ae/en/legislation.aspx', '2023-06-01', null, 'check_reference'),
  ('ct.audit.revenue_threshold', 'CT', 'Audited financial statements needed when revenue exceeds', '5000000000', 'fils',
   'Audited statements are needed above AED 50,000,000 revenue, and for every Qualifying Free Zone Person.',
   'Ministerial Decision No. 84 of 2025', 'https://tax.gov.ae/en/legislation.aspx', '2023-06-01', null, 'check_reference'),
  ('ct.participation.min_ownership', 'CT', 'Participation exemption: minimum ownership', '500', 'basis_points',
   'At least 5% of the shares.',
   'Federal Decree-Law No. 47 of 2022, Art. 23', 'https://tax.gov.ae/en/legislation.aspx', '2023-06-01', null, 'check_reference'),
  ('ct.participation.min_acquisition_cost', 'CT', 'Participation exemption: or an acquisition cost of at least', '400000000', 'fils',
   'AED 4,000,000, as an alternative to the 5% ownership test.',
   'Federal Decree-Law No. 47 of 2022, Art. 23; Ministerial Decision No. 116 of 2023', 'https://tax.gov.ae/en/legislation.aspx', '2023-06-01', null, 'check_reference'),
  ('ct.participation.min_holding_months', 'CT', 'Participation exemption: minimum holding period', '12', 'months',
   'Held, or intended to be held, for at least 12 months.',
   'Federal Decree-Law No. 47 of 2022, Art. 23', 'https://tax.gov.ae/en/legislation.aspx', '2023-06-01', null, 'check_reference'),
  ('ct.participation.min_investee_tax_rate', 'CT', 'Participation exemption: the investee is taxed at no less than', '900', 'basis_points',
   'The company invested in is taxed at 9% or more.',
   'Federal Decree-Law No. 47 of 2022, Art. 23', 'https://tax.gov.ae/en/legislation.aspx', '2023-06-01', null, 'check_reference'),
  ('ct.participation.max_non_qualifying_assets', 'CT', 'Participation exemption: at most this share of the investee''s assets non-qualifying', '5000', 'basis_points',
   'No more than 50% of the investee''s assets may be non-qualifying.',
   'Federal Decree-Law No. 47 of 2022, Art. 23', 'https://tax.gov.ae/en/legislation.aspx', '2023-06-01', null, 'check_reference'),
  ('ct.participation.restructuring_block_years', 'CT', 'Participation exemption: shares from a restructuring within this many years are excluded', '2', 'years',
   'Shares acquired in a restructuring in the last 2 years don''t qualify.',
   'Federal Decree-Law No. 47 of 2022, Art. 23', 'https://tax.gov.ae/en/legislation.aspx', '2023-06-01', null, 'check_reference'),
  ('ct.qfzp.failure_penalty_periods', 'CT', 'QFZP: periods at the standard rate after failing a condition', '5', 'count',
   'Failing a QFZP condition means the standard rate for that period and the next 4.',
   'Federal Decree-Law No. 47 of 2022, Art. 18', 'https://tax.gov.ae/en/legislation.aspx', '2023-06-01', null, 'check_reference'),
  ('ct.penalty.late_registration_waiver.months', 'CT', 'Late-registration penalty waived if the first return is filed within', '7', 'months',
   'Months after the end of the first tax period. The tax team supplies the legal reference before go-live.',
   '', 'https://tax.gov.ae/en/legislation.aspx', '2023-06-01', null, 'source_missing'),
  ('pen.late_filing.per_month_first_12', 'PENALTIES', 'Late return filing (older rule): per month, months 1 to 12', '50000', 'fils',
   'AED 500 for each month or part of a month late, for the first 12 months. From 14 April 2026: pen.late_filing.first and pen.late_filing.repeat.',
   'Cabinet Decision No. 75 of 2023 as amended', 'https://tax.gov.ae/en/legislation.aspx', '2023-06-01', '2026-04-13', 'check_reference'),
  ('pen.late_filing.per_month_after_12', 'PENALTIES', 'Late return filing (older rule): per month, from month 13', '100000', 'fils',
   'AED 1,000 for each month or part of a month late, from month 13. From 14 April 2026: pen.late_filing.first and pen.late_filing.repeat.',
   'Cabinet Decision No. 75 of 2023 as amended', 'https://tax.gov.ae/en/legislation.aspx', '2023-06-01', '2026-04-13', 'check_reference');

-- 2. calculations: versions -----------------------------------------------------------

alter table public.calculations alter column task_id drop not null;
alter table public.calculations add column client_id uuid references public.clients (id);
alter table public.calculations add column version integer;
alter table public.calculations add column workspace_json jsonb;
alter table public.calculations add column input_document_ids uuid[] not null default '{}';
alter table public.calculations add column review_comment text;

-- existing rows: the task's client, and versions in the order they were made
alter table public.calculations disable trigger calculations_guard_write;
alter table public.calculations disable trigger calculations_guard_status;
update public.calculations c set client_id = t.client_id from public.tasks t where t.id = c.task_id;
update public.calculations c set version = v.n
from (select id, row_number() over (partition by task_id, type order by created_at, id) as n from public.calculations) v
where v.id = c.id;
alter table public.calculations enable trigger calculations_guard_write;
alter table public.calculations enable trigger calculations_guard_status;

alter table public.calculations alter column client_id set not null;
alter table public.calculations alter column version set not null;
alter table public.calculations add constraint calculations_version_positive check (version > 0);
alter table public.calculations drop constraint calculations_status_check;
alter table public.calculations add constraint calculations_status_check check (status in ('draft', 'in_review', 'approved', 'superseded'));
create unique index calculations_task_version_idx on public.calculations (task_id, type, version) where task_id is not null;
create index calculations_client_idx on public.calculations (client_id);

-- a task's calculation always belongs to the task's client
create or replace function public.calculation_client_from_task()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.task_id is not null then
    select t.client_id into new.client_id from public.tasks t where t.id = new.task_id;
  end if;
  if new.client_id is null then
    raise exception 'A calculation belongs to a client.' using errcode = '23502';
  end if;
  return new;
end;
$$;

create trigger calculations_client_from_task
  before insert or update of task_id, client_id on public.calculations
  for each row execute function public.calculation_client_from_task();

-- An approved version is read-only; the only change allowed is becoming "superseded"
-- when a newer version is saved. Superseded versions are read-only.
create or replace function public.guard_calculation_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and old.status = 'approved' then
    if new.status = 'superseded'
       and (to_jsonb(new) - array['status', 'updated_at']) = (to_jsonb(old) - array['status', 'updated_at']) then
      return new;
    end if;
    raise exception 'An approved calculation is read-only. Save a new version to change it.' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and old.status = 'superseded' then
    raise exception 'An older version is read-only.' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- Staff change calculations only through the functions below (Save, Send for review,
-- Send back, Approve), so versions, statuses and the reviewer can't be skipped.
create or replace function public.guard_calculation_status()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user = 'authenticated' then
    raise exception 'Use the calculator''s Save, Send for review and Approve buttons to change a calculation.' using errcode = '42501';
  end if;
  return new;
end;
$$;

create or replace function public.guard_calculation_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user = 'authenticated' then
    raise exception 'Use "Save" in the calculator to save a calculation.' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger calculations_guard_insert
  before insert on public.calculations
  for each row execute function public.guard_calculation_insert();

-- The lines are written with their version and never changed afterwards (the
-- approval only records the reviewer on manual lines).
create or replace function public.guard_calculation_line_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user = 'authenticated' then
    raise exception 'Calculation lines are saved with each version. Save a new version to change them.' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.calculations c
    where c.id = coalesce(new.calculation_id, old.calculation_id) and c.status in ('approved', 'superseded')
  ) then
    raise exception 'An approved calculation is read-only. Save a new version to change it.' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- who changed a line: kept from the version where the change was made
create or replace function public.stamp_calculation_line()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.source = 'manual' or new.final_treatment is distinct from new.suggested_treatment or new.excluded then
      new.edited_by := coalesce(new.edited_by, auth.uid());
    end if;
    if new.source = 'manual' then
      new.reviewer_approved_by := null;
    end if;
  end if;
  return new;
end;
$$;

-- 3. Save, send for review, send back, approve ----------------------------------------

/** The latest version of a task's calculation of this type (null if none). */
create or replace function public.latest_calculation_id(p_task_id uuid, p_type text)
returns uuid
language sql
stable
security invoker
set search_path = ''
as $$
  select id from public.calculations
  where task_id = p_task_id and type = p_type and archived_at is null
  order by version desc
  limit 1
$$;

-- Saves the calculator's workspace as a new version (with its lines), all or nothing.
-- The server works the result and the lines out again from the workspace first.
create or replace function public.save_calculation_version(
  p_task_id uuid,
  p_type text,
  p_workspace jsonb,
  p_result jsonb,
  p_lines jsonb,
  p_document_ids uuid[]
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_task public.tasks;
  v_code text;
  v_prev public.calculations;
  v_id uuid;
begin
  if not public.is_staff() then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  select * into v_task from public.tasks where id = p_task_id and archived_at is null;
  if v_task.id is null then
    raise exception 'Task not found.' using errcode = 'P0002';
  end if;
  if v_task.filed_at is not null then
    raise exception 'This return is filed. Its calculation is read-only.' using errcode = '42501';
  end if;
  select s.code into v_code from public.services s where s.id = v_task.service_id;
  if not ((v_code = 'CT-1.4' and p_type = 'ct') or (v_code = 'VAT-2.4' and p_type = 'vat')) then
    raise exception 'This task has no % calculator.', upper(coalesce(p_type, '?')) using errcode = '23514';
  end if;
  if p_workspace is null or jsonb_typeof(p_workspace) <> 'object' then
    raise exception 'Nothing to save.' using errcode = '23514';
  end if;
  if exists (
    select 1 from unnest(coalesce(p_document_ids, '{}'::uuid[])) as d(id)
    where not exists (select 1 from public.client_documents cd where cd.id = d.id and cd.client_id = v_task.client_id)
  ) then
    raise exception 'A document does not belong to this client.' using errcode = '42501';
  end if;

  select * into v_prev from public.calculations
  where task_id = p_task_id and type = p_type and archived_at is null
  order by version desc limit 1
  for update;
  if v_prev.status = 'in_review' then
    raise exception 'This calculation is with the reviewer. Take it back from review, or wait for it to be approved or sent back.' using errcode = '23514';
  end if;

  update public.calculations set status = 'superseded'
  where task_id = p_task_id and type = p_type and status in ('draft', 'approved') and archived_at is null;
  -- a change after approval needs a new approval before the return can be filed
  if v_prev.status = 'approved' then
    update public.tasks set reviewer_signed_off_by = null, reviewer_signed_off_at = null, last_update_at = now()
    where id = p_task_id and filed_at is null;
  end if;

  insert into public.calculations (task_id, client_id, type, version, workspace_json, result_json, input_document_ids, status, prepared_by)
  values (p_task_id, v_task.client_id, p_type, coalesce(v_prev.version, 0) + 1, p_workspace, p_result, coalesce(p_document_ids, '{}'::uuid[]), 'draft', auth.uid())
  returning id into v_id;

  insert into public.calculation_lines (calculation_id, account, label, amount_fils, suggested_treatment, final_treatment, source, edit_reason, excluded, details, sort_order, edited_by)
  select v_id, l.account, l.label, l.amount_fils, l.suggested_treatment, l.final_treatment, coalesce(l.source, 'auto'),
         nullif(trim(coalesce(l.edit_reason, '')), ''), coalesce(l.excluded, false), coalesce(l.details, '{}'::jsonb), coalesce(l.sort_order, 0),
         -- the person who made a change keeps it while the change stays the same
         (select p.edited_by from public.calculation_lines p
          where p.calculation_id = v_prev.id
            and p.details ->> 'key' = l.details ->> 'key'
            and p.final_treatment is not distinct from l.final_treatment
            and p.edit_reason is not distinct from nullif(trim(coalesce(l.edit_reason, '')), '')
          limit 1)
  from jsonb_to_recordset(coalesce(p_lines, '[]'::jsonb)) as l(
    account text, label text, amount_fils bigint, suggested_treatment text, final_treatment text,
    source text, edit_reason text, excluded boolean, details jsonb, sort_order integer
  );

  update public.tasks set last_update_at = now() where id = p_task_id and filed_at is null;
  return v_id;
end;
$$;

create or replace function public.submit_calculation(p_calculation_id uuid, p_result jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_calc public.calculations;
begin
  if not public.is_staff() then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  select * into v_calc from public.calculations where id = p_calculation_id for update;
  if v_calc.id is null or v_calc.status <> 'draft' then
    raise exception 'Only the latest saved draft can be sent for review.' using errcode = '23514';
  end if;
  if v_calc.id <> public.latest_calculation_id(v_calc.task_id, v_calc.type) then
    raise exception 'Only the latest saved draft can be sent for review.' using errcode = '23514';
  end if;
  update public.calculations set status = 'in_review', result_json = coalesce(p_result, result_json) where id = p_calculation_id;
end;
$$;

-- the preparer takes it back from review (to change it)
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
    raise exception 'Only a calculation in review can be taken back.' using errcode = '23514';
  end if;
end;
$$;

-- the reviewer sends it back to the preparer, with a comment
create or replace function public.return_calculation(p_calculation_id uuid, p_comment text)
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
    raise exception 'Only a calculation in review can be sent back.' using errcode = '23514';
  end if;
  if not public.is_task_reviewer(v_calc.task_id) then
    raise exception 'Only the task''s reviewer (or the Head of department) can send it back.' using errcode = '42501';
  end if;
  if v_calc.prepared_by = auth.uid() then
    raise exception 'The reviewer must be a different person from the preparer.' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_comment, ''))) = 0 then
    raise exception 'Say what needs changing.' using errcode = '23514';
  end if;
  update public.calculations
  set status = 'draft', review_comment = trim(p_comment), reviewed_by = auth.uid(), reviewed_at = now()
  where id = p_calculation_id;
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
  if coalesce((p_result ->> 'final')::boolean, false) is not true then
    raise exception 'Every question must be answered and every HIGH and MEDIUM flag resolved before approval.' using errcode = '23514';
  end if;
  -- approving the calculation approves its manual lines
  update public.calculation_lines set reviewer_approved_by = auth.uid()
  where calculation_id = p_calculation_id and source = 'manual' and reviewer_approved_by is null;
  update public.calculations
  set status = 'approved', reviewed_by = auth.uid(), reviewed_at = now(), review_comment = null, result_json = p_result
  where id = p_calculation_id;
  -- the reviewer's sign-off on the task (needed before it can be marked Filed)
  update public.tasks set reviewer_signed_off_by = auth.uid(), reviewer_signed_off_at = now(), last_update_at = now()
  where id = v_calc.task_id and filed_at is null
    and (assignee_id is distinct from auth.uid() or public.is_head_or_admin());
end;
$$;

-- the old one-file-at-a-time calculator (before the real calculator came in)
revoke execute on function public.create_calculation(uuid, text, text, jsonb, jsonb) from authenticated;
revoke execute on function public.approve_calculation_line(uuid) from authenticated;

grant execute on function
  public.latest_calculation_id(uuid, text),
  public.save_calculation_version(uuid, text, jsonb, jsonb, jsonb, uuid[]),
  public.return_calculation(uuid, text)
to authenticated;

-- 4. Filed needs the approved calculation ----------------------------------------------

create or replace function public.guard_task_filing()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.stage = 'Filed' and old.stage is distinct from 'Filed' then
    if new.reviewer_signed_off_at is null then
      raise exception 'This can''t be marked Filed until the reviewer has signed it off.' using errcode = '23514';
    end if;
    -- a CT or VAT return: its latest calculation must be approved by the reviewer too
    if exists (select 1 from public.services s where s.id = new.service_id and s.code in ('CT-1.4', 'VAT-2.4'))
       and not exists (
         select 1 from public.calculations c
         where c.task_id = new.id and c.archived_at is null and c.status = 'approved'
           and c.version = (select max(c2.version) from public.calculations c2 where c2.task_id = new.id and c2.type = c.type and c2.archived_at is null)
       ) then
      raise exception 'This can''t be marked Filed until the reviewer has approved the calculation.' using errcode = '23514';
    end if;
  end if;
  -- a filed task is read-only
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

-- =============================================================================
-- Phase 6: proposals. Approval below the minimum fee, accepting (tasks, repeats
-- and invoice records in ONE transaction), renewals, and the link between work
-- and the invoices it triggers.
-- =============================================================================

-- Which proposal line a repeat / task / invoice belongs to (so filing a task
-- can make the right invoice ready to raise).
alter table public.recurrences add column proposal_line_id uuid references public.proposal_lines (id);
alter table public.tasks add column proposal_line_id uuid references public.proposal_lines (id);
alter table public.invoices add column proposal_line_id uuid references public.proposal_lines (id);
-- the share of the line this invoice covers, e.g. 5000 = 50% (50/50 payment term)
alter table public.invoices add column share_bp integer not null default 10000 check (share_bp between 1 and 10000);
-- for retainers: the date the next retainer invoice is due to appear
alter table public.proposals add column next_retainer_date date;

-- A proposal with any fee below the minimum (setting min_fee_for_approval_fils)
-- needs the Head of department's approval before it can be sent.
create or replace function public.proposal_needs_approval(p_proposal_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.proposal_lines l, public.settings s
    where l.proposal_id = p_proposal_id
      and l.archived_at is null
      and s.key = 'min_fee_for_approval_fils'
      and jsonb_typeof(s.value) = 'number'
      and l.unit_fee_fils < (s.value)::text::bigint
  )
$$;

create or replace function public.guard_proposal_send()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'sent' and old.status is distinct from 'sent' then
    if public.proposal_needs_approval(new.id) and new.approved_by is null then
      raise exception 'A fee is below the minimum, so the Head of department must approve this proposal before it is sent.' using errcode = '23514';
    end if;
    if not exists (select 1 from public.proposal_lines where proposal_id = new.id and archived_at is null) then
      raise exception 'Add at least one service before sending.' using errcode = '23514';
    end if;
    new.sent_at := coalesce(new.sent_at, now());
  end if;
  if new.status = 'accepted' and old.status is distinct from 'accepted' and old.status <> 'sent' then
    raise exception 'Only a sent proposal can be accepted.' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger proposals_guard_send
  before update on public.proposals
  for each row execute function public.guard_proposal_send();

-- Changing the services or fees cancels an earlier approval.
create or replace function public.reset_proposal_approval()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.proposals set approved_by = null, approved_at = null
  where id = coalesce(new.proposal_id, old.proposal_id) and approved_by is not null;
  return null;
end;
$$;

create trigger proposal_lines_reset_approval
  after insert or update on public.proposal_lines
  for each row execute function public.reset_proposal_approval();

-- The Head of department (or Admin) approves a proposal with a low fee.
create or replace function public.approve_proposal(p_proposal_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_head_or_admin() then
    raise exception 'Only the Head of department can approve proposals.' using errcode = '42501';
  end if;
  update public.proposals
  set approved_by = auth.uid(), approved_at = now(), status = 'draft'
  where id = p_proposal_id and status in ('pending_approval', 'draft');
  if not found then
    raise exception 'This proposal is not waiting for approval.' using errcode = 'P0002';
  end if;
end;
$$;

-- Accepting a proposal, all in one transaction. The plan (which tasks, repeats
-- and invoice records to create) is worked out by the app from the rules and
-- passed in; this function checks it and writes it.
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

  -- one-off work: one task per line
  for r in select value from jsonb_array_elements(coalesce(p_plan -> 'tasks', '[]'::jsonb)) loop
    v_task := public.create_task(
      r || jsonb_build_object('client_id', v_p.client_id, 'assignee_id', coalesce(v_owner, auth.uid()))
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

-- "Renew": next year's draft from last year's proposal.
create or replace function public.renew_proposal(p_proposal_id uuid, p_valid_until date)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_p public.proposals;
  v_new uuid;
begin
  select * into v_p from public.proposals where id = p_proposal_id;
  if v_p.id is null then
    raise exception 'Proposal not found.' using errcode = 'P0002';
  end if;
  insert into public.proposals (client_id, payment_term, retainer_frequency, valid_until, vat_rate_bp, body_overrides, renewed_from_id, notes)
  values (v_p.client_id, v_p.payment_term, v_p.retainer_frequency, p_valid_until, v_p.vat_rate_bp, v_p.body_overrides, v_p.id, v_p.notes)
  returning id into v_new;
  insert into public.proposal_lines (proposal_id, service_id, description, quantity, unit_fee_fils, line_total_fils, sort_order)
  select v_new, l.service_id, l.description, l.quantity, l.unit_fee_fils, l.line_total_fils, l.sort_order
  from public.proposal_lines l join public.services s on s.id = l.service_id
  where l.proposal_id = p_proposal_id and l.archived_at is null and s.enabled;
  return v_new;
end;
$$;

-- When work reaches the right moment, its invoice becomes ready to raise:
--   on submission -> the task reaches Filed (returns), or the same moment on the
--                    other trackers: Submitted (registration / deregistration),
--                    Updated on EmaraTax (compliance), Delivered (TP), Advice sent
--   on completion -> the task is done / closed
--   50/50         -> second half when the draft goes to the client
create or replace function public.trigger_invoices_for_task()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event text;
  v_inv uuid;
begin
  if new.proposal_line_id is null then
    return null;
  end if;
  if new.stage in ('Filed', 'Submitted', 'Updated on EmaraTax', 'Delivered', 'Advice sent') and old.stage is distinct from new.stage then
    v_event := 'filed';
  elsif new.status in ('done', 'closed') and old.status not in ('done', 'closed') then
    v_event := 'closed';
  elsif new.draft_sent_at is not null and old.draft_sent_at is null then
    v_event := 'draft_sent';
  else
    return null;
  end if;

  select id into v_inv from public.invoices
  where proposal_line_id = new.proposal_line_id and trigger_event = v_event and raise_from is null and status = 'to_raise' and archived_at is null
  order by created_at
  limit 1
  for update;
  if v_inv is not null then
    update public.invoices set raise_from = public.dubai_today(), date_of_supply = public.dubai_today(), task_id = new.id where id = v_inv;
  end if;
  -- "on submission" also counts a filing as the completion of returns
  if v_event = 'filed' then
    select id into v_inv from public.invoices
    where proposal_line_id = new.proposal_line_id and trigger_event = 'closed' and raise_from is null and status = 'to_raise' and archived_at is null
    order by created_at limit 1 for update;
    if v_inv is not null then
      update public.invoices set raise_from = public.dubai_today(), date_of_supply = public.dubai_today(), task_id = new.id where id = v_inv;
    end if;
  end if;
  return null;
end;
$$;

create trigger tasks_trigger_invoices
  after update on public.tasks
  for each row execute function public.trigger_invoices_for_task();

-- Repeating tasks created by the daily job keep the link to the proposal line.
create or replace function public.copy_recurrence_line()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.recurrence_id is not null and new.proposal_line_id is null then
    select proposal_line_id into new.proposal_line_id from public.recurrences where id = new.recurrence_id;
  end if;
  return new;
end;
$$;

create trigger tasks_copy_recurrence_line
  before insert on public.tasks
  for each row execute function public.copy_recurrence_line();

-- A common package in one click.
insert into public.bundles (name, description) values ('CT return + 4 VAT returns', 'Corporate Tax return for the year and four quarterly VAT returns');
insert into public.bundle_items (bundle_id, service_id, quantity, sort_order)
select b.id, s.id, v.qty, v.ord
from public.bundles b, (values ('CT-1.4', 1, 1), ('VAT-2.4', 4, 2)) as v(code, qty, ord)
join public.services s on s.code = v.code
where b.name = 'CT return + 4 VAT returns';

grant execute on function
  public.proposal_needs_approval(uuid),
  public.approve_proposal(uuid),
  public.accept_proposal(uuid, jsonb),
  public.renew_proposal(uuid, date)
to authenticated;

-- Staff edit draft proposals: removing a line archives it (lines are locked
-- once the proposal is sent, by guard_proposal_line_write).
drop trigger proposal_lines_guard_archive on public.proposal_lines;

-- Files sent with an email (e.g. the proposal or invoice PDF), stored in the
-- private bucket: [{ "filename": "...", "path": "..." }]
alter table public.email_outbox add column attachments jsonb not null default '[]'::jsonb;

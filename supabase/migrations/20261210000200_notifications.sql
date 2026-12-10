-- =============================================================================
-- Notifications: the bell, the Notifications page and each person's own settings.
--
-- Builds on what was there: the `notifications` table, `notification_reads` (read state
-- for entries sent to everyone), the updates feed triggers (20261127000300), the daily
-- job and the email outbox. New here:
--   * every entry has a TYPE (what it is about), worked out from its kind;
--   * each person chooses, per type: off, in the app, or also by email (in the morning
--     summary, or straight away). The database applies it, so no screen can skip it;
--   * proposals (waiting for approval, approved, accepted, rejected) and calculations
--     (sent for review, sent back, approved) tell the right person, whichever screen did it;
--   * an import sends ONE summary per person instead of one entry per task;
--   * only the database writes notifications: staff can no longer insert one for somebody
--     else, and can only change the "read" mark on their own;
--   * Supabase Realtime, so a new one appears without refreshing (row rules still apply).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Types and the filters on the Notifications page
--    (the same lists are in lib/notifications/types.ts; a test compares them)
-- ---------------------------------------------------------------------------
create or replace function public.notification_type(p_kind text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_kind in ('assigned', 'new_repeating_task') then 'assigned'
    when p_kind in ('deadline_soon', 'licence_renewal', 'retainer_renewal', 'fta_follow_up') then 'deadline'
    when p_kind in ('overdue', 'past_expected', 'no_update', 'client_not_responding', 'invoice_overdue') then 'overdue'
    when p_kind in ('documents_received') then 'documents'
    when p_kind in ('approval_needed', 'approved', 'sent_back') then 'approval'
    when p_kind in ('proposal_accepted', 'proposal_rejected', 'proposal_expired') then 'proposal'
    when p_kind in ('rule_change', 'rule_confirmed') then 'rule'
    when p_kind in ('import_finished') then 'import'
    else 'other'
  end
$$;

create or replace function public.notification_group(p_type text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_type
    when 'assigned' then 'assigned'
    when 'deadline' then 'deadlines'
    when 'overdue' then 'deadlines'
    when 'documents' then 'clients'
    when 'proposal' then 'clients'
    when 'approval' then 'approvals'
    else 'system'
  end
$$;

alter table public.notifications
  add column type text generated always as (public.notification_type(kind)) stored,
  -- 'waiting' = someone asked for this one by email straight away; the app sends it and marks it 'done'
  add column instant_email text not null default 'none' check (instant_email in ('none', 'waiting', 'done'));

create index notifications_instant_idx on public.notifications (created_at) where instant_email = 'waiting';

-- ---------------------------------------------------------------------------
-- 2. Each person's own settings. No row = "in the app".
-- ---------------------------------------------------------------------------
create table public.notification_settings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default public.request_uid() references public.profiles (id) on delete cascade,
  type text not null check (type in ('assigned', 'deadline', 'overdue', 'documents', 'approval', 'proposal', 'rule', 'import', 'other')),
  -- off, in the app, in the app + the morning summary email, in the app + an email straight away
  delivery text not null default 'app' check (delivery in ('off', 'app', 'daily', 'instant')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  unique (user_id, type)
);
comment on table public.notification_settings is 'What each person wants to hear about, and how. Each person changes only their own.';

create trigger notification_settings_set_updated_at
  before update on public.notification_settings
  for each row execute function public.set_updated_at();
create trigger notification_settings_audit
  after insert or update or delete on public.notification_settings
  for each row execute function public.audit_row_change();
create trigger notification_settings_no_delete
  before delete on public.notification_settings
  for each row execute function public.prevent_hard_delete();

alter table public.notification_settings enable row level security;
revoke all on public.notification_settings from anon, authenticated;
grant select, insert, update on public.notification_settings to authenticated;
grant all on public.notification_settings to service_role;
revoke truncate on public.notification_settings from service_role;
create trigger notification_settings_no_truncate before truncate on public.notification_settings
  for each statement execute function public.refuse_truncate();

create policy notification_settings_select on public.notification_settings
  for select to authenticated using ((select public.is_staff()) and user_id = (select auth.uid()));
create policy notification_settings_insert on public.notification_settings
  for insert to authenticated with check ((select public.is_staff()) and user_id = (select auth.uid()));
create policy notification_settings_update on public.notification_settings
  for update to authenticated
  using ((select public.is_staff()) and user_id = (select auth.uid()))
  with check ((select public.is_staff()) and user_id = (select auth.uid()));

-- the daily job reads them for the morning summary
grant select on public.notification_settings to finapt_jobs;
create policy notification_settings_jobs_read on public.notification_settings for select to finapt_jobs using (true);

-- the old "Daily summary email" switch becomes "in the app + the morning summary" for every type
insert into public.notification_settings (user_id, type, delivery)
select p.id, t.type, 'daily'
from public.profiles p
cross join unnest(array['assigned', 'deadline', 'overdue', 'documents', 'approval', 'proposal', 'rule', 'import', 'other']) as t (type)
where p.daily_summary_email;
comment on column public.profiles.daily_summary_email is 'No longer used (10 Dec 2026): see notification_settings.';

-- what I chose for one type of notification
create or replace function public.my_notification_delivery(p_type text)
returns text
language sql
stable
set search_path = ''
as $$
  select coalesce((select s.delivery from public.notification_settings s where s.user_id = auth.uid() and s.type = p_type), 'app')
$$;
revoke execute on function public.my_notification_delivery(text) from public, anon;
grant execute on function public.my_notification_delivery(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. The settings are applied as each entry is written
-- ---------------------------------------------------------------------------
create or replace function public.apply_notification_settings()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_type text := public.notification_type(new.kind);
  v_delivery text;
begin
  if new.user_id is null then
    -- for everyone: each person's own "off" hides it (see the select policy)
    if exists (
      select 1 from public.notification_settings s join public.profiles p on p.id = s.user_id
      where s.type = v_type and s.delivery = 'instant' and p.active and p.archived_at is null
    ) then
      new.instant_email := 'waiting';
    end if;
    return new;
  end if;

  select delivery into v_delivery from public.notification_settings where user_id = new.user_id and type = v_type;
  if v_delivery = 'off' then
    return null; -- switched off: nothing is written
  end if;
  if v_delivery = 'instant' then
    new.instant_email := 'waiting';
  end if;
  return new;
end;
$$;
revoke execute on function public.apply_notification_settings() from public, anon, authenticated;

create trigger notifications_apply_settings
  before insert on public.notifications
  for each row execute function public.apply_notification_settings();

-- ---------------------------------------------------------------------------
-- 4. Who may read and change notifications
-- ---------------------------------------------------------------------------
drop policy notifications_select on public.notifications;
create policy notifications_select on public.notifications
  for select to authenticated
  using (
    (select public.is_staff())
    and (
      user_id = (select auth.uid())
      or (user_id is null and public.my_notification_delivery(type) <> 'off')
    )
  );

-- Only the database writes notifications (triggers, the functions below, the daily job).
-- Before, any staff login could have added one for anybody.
drop policy notifications_insert on public.notifications;
revoke insert, update on public.notifications from authenticated;
-- the only thing a person changes on their own entry is the "read" mark
grant update (read_at) on public.notifications to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Reading them (the bell, the Notifications page and the dashboard use the same two)
-- ---------------------------------------------------------------------------
-- p_show: all, unread, or a filter (assigned, deadlines, clients, approvals, system)
create or replace function public.my_notifications(p_show text default 'all', p_limit integer default 20)
returns table (id uuid, kind text, type text, title text, body text, link text, created_at timestamptz, unread boolean)
language sql
stable
set search_path = ''
as $$
  select x.id, x.kind, x.type, x.title, x.body, x.link, x.created_at, x.unread
  from (
    select n.id, n.kind, n.type, n.title, n.body, n.link, n.created_at,
           case
             when n.user_id is not null then n.read_at is null
             -- sent to everyone: unread until you read it, but not what was sent before you joined
             else n.created_at >= (select p.created_at from public.profiles p where p.id = auth.uid())
                  and not exists (select 1 from public.notification_reads r where r.notification_id = n.id and r.user_id = auth.uid())
           end as unread
    from public.notifications n
    where n.archived_at is null and (n.user_id is null or n.user_id = auth.uid())
  ) x
  where p_show = 'all' or (p_show = 'unread' and x.unread) or public.notification_group(x.type) = p_show
  order by x.created_at desc, x.id
  limit least(greatest(coalesce(p_limit, 20), 1), 1000)
$$;

-- how many are unread: in total, and behind each filter
create or replace function public.my_notification_counts()
returns jsonb
language sql
stable
set search_path = ''
as $$
  with mine as (
    select public.notification_group(n.type) as grp
    from public.notifications n
    where n.archived_at is null
      and case
            when n.user_id is not null then n.user_id = auth.uid() and n.read_at is null
            else n.created_at >= (select p.created_at from public.profiles p where p.id = auth.uid())
                 and not exists (select 1 from public.notification_reads r where r.notification_id = n.id and r.user_id = auth.uid())
          end
  )
  select jsonb_build_object(
    'unread', count(*),
    'assigned', count(*) filter (where grp = 'assigned'),
    'deadlines', count(*) filter (where grp = 'deadlines'),
    'clients', count(*) filter (where grp = 'clients'),
    'approvals', count(*) filter (where grp = 'approvals'),
    'system', count(*) filter (where grp = 'system')
  ) from mine
$$;

-- p_ids null = all of mine
create or replace function public.mark_notifications_read(p_ids uuid[] default null)
returns void
language sql
set search_path = ''
as $$
  update public.notifications set read_at = now()
  where user_id = auth.uid() and read_at is null and (p_ids is null or id = any (p_ids));
  insert into public.notification_reads (notification_id, user_id)
  select n.id, auth.uid() from public.notifications n
  where n.user_id is null and n.archived_at is null and (p_ids is null or n.id = any (p_ids))
    and not exists (select 1 from public.notification_reads r where r.notification_id = n.id and r.user_id = auth.uid())
  on conflict (notification_id, user_id) do nothing;
$$;

revoke execute on function
  public.notification_type(text),
  public.notification_group(text),
  public.my_notifications(text, integer),
  public.my_notification_counts(),
  public.mark_notifications_read(uuid[])
from public, anon;
grant execute on function
  public.notification_type(text),
  public.notification_group(text),
  public.my_notifications(text, integer),
  public.my_notification_counts(),
  public.mark_notifications_read(uuid[])
to authenticated;
-- the generated column needs it for whoever writes the row
grant execute on function public.notification_type(text) to finapt_jobs, service_role;

-- ---------------------------------------------------------------------------
-- 6. Proposals: waiting for approval, approved, accepted, rejected
-- ---------------------------------------------------------------------------
-- Who can approve: the active Heads of department, or the Admins when there is no Head.
create or replace function public.approver_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select id from public.profiles where active and archived_at is null and role = 'head'
  union
  select id from public.profiles
  where active and archived_at is null and role = 'admin'
    and not exists (select 1 from public.profiles where active and archived_at is null and role = 'head')
$$;
revoke execute on function public.approver_ids() from public, anon, authenticated;

create or replace function public.feed_proposal_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_client text;
  v_owner uuid;
  v_link text := '/proposals/' || new.id;
  v_person uuid;
begin
  if new.approved_at is not null and new.approved_at is distinct from old.approved_at and new.created_by is not null then
    perform public.feed_notify(new.created_by, 'approved', 'Proposal ' || new.ref_no || ' approved', 'You can now send it to the client.', v_link);
  end if;
  if new.status is not distinct from old.status then
    return null;
  end if;
  select legal_name, owner_id into v_client, v_owner from public.clients where id = new.client_id;

  if new.status = 'pending_approval' then
    for v_person in select public.approver_ids() loop
      perform public.feed_notify(v_person, 'approval_needed', 'Approve proposal ' || new.ref_no || ' (fee below the minimum)', v_client, v_link);
    end loop;
  elsif new.status in ('accepted', 'rejected') then
    -- whoever wrote it, the client's account owner, and the Head of department
    for v_person in
      select x from (select new.created_by union select v_owner union select public.approver_ids()) as p (x) where x is not null
    loop
      perform public.feed_notify(v_person, 'proposal_' || new.status, v_client || ' ' || new.status || ' proposal ' || new.ref_no, null, v_link);
    end loop;
  end if;
  return null;
end;
$$;
revoke execute on function public.feed_proposal_change() from public, anon, authenticated;

create trigger proposals_feed_change
  after update of status, approved_at on public.proposals
  for each row execute function public.feed_proposal_change();

-- ---------------------------------------------------------------------------
-- 7. Calculations: sent for review, sent back, approved
-- ---------------------------------------------------------------------------
create or replace function public.feed_calculation_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reviewer uuid;
  v_period text;
  v_label text := public.task_label(new.task_id);
  v_link text := '/tasks/' || new.task_id || '/calculator?calc=' || new.id;
  v_person uuid;
begin
  if new.task_id is null or new.status is not distinct from old.status then
    return null;
  end if;
  select reviewer_id, period_label into v_reviewer, v_period from public.tasks where id = new.task_id;

  if new.status = 'in_review' then
    -- the task's reviewer; with no reviewer (or when the reviewer prepared it), whoever can approve
    if v_reviewer is not null and v_reviewer is distinct from new.prepared_by then
      perform public.feed_notify(v_reviewer, 'approval_needed', 'Calculation to review: ' || v_label, v_period, v_link);
    else
      for v_person in select x from public.approver_ids() as x where x is distinct from new.prepared_by loop
        perform public.feed_notify(v_person, 'approval_needed', 'Calculation to review: ' || v_label, v_period, v_link);
      end loop;
    end if;
  elsif new.prepared_by is not null and new.status = 'approved' then
    perform public.feed_notify(new.prepared_by, 'approved', 'Calculation approved: ' || v_label, v_period, v_link);
  elsif new.prepared_by is not null and new.status = 'draft' and old.status = 'in_review' and new.reviewed_at is distinct from old.reviewed_at then
    -- sent back by the reviewer (not taken back by the preparer)
    perform public.feed_notify(new.prepared_by, 'sent_back', 'Calculation sent back: ' || v_label, new.review_comment, v_link);
  end if;
  return null;
end;
$$;
revoke execute on function public.feed_calculation_change() from public, anon, authenticated;

create trigger calculations_feed_change
  after update of status on public.calculations
  for each row execute function public.feed_calculation_change();

-- ---------------------------------------------------------------------------
-- 8. An import: one summary per person, not one entry per task
-- ---------------------------------------------------------------------------
-- The same function as 20261208000300, with one addition: a plan marked "import" keeps the
-- "assigned to you" trigger quiet (finish_import() below sends the summary).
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
  v_import boolean := coalesce((p_plan ->> 'import')::boolean, false);
begin
  if not public.is_staff() then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  if v_import then
    perform set_config('app.bulk_reassign', 'on', true);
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

  if v_import then
    perform set_config('app.bulk_reassign', 'off', true);
  end if;
  return jsonb_build_object('client_id', v_id, 'tasks', to_jsonb(v_tasks), 'repeats', v_repeats);
end;
$$;

-- Called once, when the last part of the file is saved. Tells the person who ran the import, the
-- Head of department, and each person who got clients or work from it. The numbers are counted
-- here, from clients the caller really added, never taken from the page.
create or replace function public.finish_import(p_client_ids uuid[], p_not_saved integer default 0)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_ids uuid[];
  v_clients integer;
  v_tasks integer;
  v_failed integer := greatest(coalesce(p_not_saved, 0), 0);
  v_title text;
  v_body text;
  r record;
begin
  if not public.is_staff() then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  select coalesce(array_agg(id), '{}') into v_ids
  from public.clients
  where id = any (p_client_ids) and created_by = v_me and created_at > now() - interval '1 day' and archived_at is null;
  v_clients := cardinality(v_ids);
  if v_clients = 0 and v_failed = 0 then
    return;
  end if;
  select count(*) into v_tasks from public.tasks where client_id = any (v_ids) and archived_at is null;

  v_title := 'Import finished: ' || v_clients || case when v_clients = 1 then ' client' else ' clients' end || ' added';
  v_body := concat_ws(' · ',
    v_tasks || case when v_tasks = 1 then ' task' else ' tasks' end || ' created',
    case when v_failed > 0 then v_failed || ' not saved' end);
  -- the person who ran it too: a long import finishes while they are doing something else
  for r in select v_me as who union select public.approver_ids() loop
    insert into public.notifications (user_id, kind, title, body, link) values (r.who, 'import_finished', v_title, v_body, '/clients');
  end loop;

  for r in
    select p.id as who,
           (select count(*) from public.clients c where c.id = any (v_ids) and c.owner_id = p.id) as clients,
           (select count(*) from public.tasks t where t.client_id = any (v_ids) and t.assignee_id = p.id and t.archived_at is null) as tasks
    from public.profiles p
    where p.active and p.archived_at is null and p.id <> v_me
  loop
    continue when r.clients = 0 and r.tasks = 0;
    insert into public.notifications (user_id, kind, title, body, link)
    values (r.who, 'assigned',
            'From the import, now yours: ' || concat_ws(' and ',
              case when r.clients > 0 then r.clients || case when r.clients = 1 then ' client' else ' clients' end end,
              case when r.tasks > 0 then r.tasks || case when r.tasks = 1 then ' task' else ' tasks' end end),
            null, case when r.tasks > 0 then '/my-work' else '/clients?owner=' || r.who end);
  end loop;
end;
$$;
revoke execute on function public.finish_import(uuid[], integer) from public, anon;
grant execute on function public.finish_import(uuid[], integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 9. Emails "straight away"
-- ---------------------------------------------------------------------------
-- Takes the waiting ones, once: two servers asking at the same moment never both get the same entry.
-- One row per person to email. Entries older than two days are only marked done: an old "instant"
-- email is worse than none, and it is still in the app. Only the server (service role) may call it.
create or replace function public.claim_instant_notifications()
returns table (notification_id uuid, user_id uuid, email text, full_name text, title text, body text, link text, created_at timestamptz)
language sql
security definer
set search_path = ''
as $$
  with claimed as (
    update public.notifications n set instant_email = 'done'
    where n.instant_email = 'waiting'
    returning n.id, n.user_id, n.type, n.title, n.body, n.link, n.created_at
  )
  select c.id, p.id, p.email, p.full_name, c.title, c.body, c.link, c.created_at
  from claimed c
  join public.profiles p on p.active and p.archived_at is null and (
    p.id = c.user_id
    or (c.user_id is null and exists (
      select 1 from public.notification_settings s where s.user_id = p.id and s.type = c.type and s.delivery = 'instant'
    ))
  )
  where c.created_at > now() - interval '2 days'
  order by p.id, c.created_at, c.id
$$;
revoke execute on function public.claim_instant_notifications() from public, anon, authenticated;
grant execute on function public.claim_instant_notifications() to service_role;

-- ---------------------------------------------------------------------------
-- 10. Realtime: new entries reach the open page at once. Supabase checks the select policy
--     above for every person before it sends them a row.
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications') then
    alter publication supabase_realtime add table public.notifications;
  end if;
end;
$$;

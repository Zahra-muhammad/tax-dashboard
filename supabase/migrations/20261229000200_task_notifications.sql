-- =============================================================================
-- Task notifications: assigned, due soon and overdue (29 Dec 2026).
--
-- Builds on the notifications of 20261210000200 (the bell, the Notifications page, each
-- person's settings, Realtime). New here:
--   * tasks.assigned_by: who gave a task to its person. The database sets it at every
--     assignment (a form, the assistant, a bulk assign, an accepted proposal); nobody sets it
--     by hand.
--   * notifications.task_id / task_ids / dedupe_key: what a notice is about, and a key that
--     lets each notice happen only once (same task, kind, date and person).
--   * The kinds, in FinApt's agreed wording:
--       task_assigned   "New task assigned: <task> – <client> (due <date>, finish-by)"
--       tasks_assigned  "You've been assigned 12 tasks" (several at once: one per person)
--       task_due_soon   "Due soon (finish-by): <task> – <client>, due <date>"
--       task_overdue    "Overdue (legal deadline): <task> – <client>, was due <date>"
--     Due soon and overdue are written by the 08:00 job (lib/jobs/task-notices.ts).
--     A new kind goes in notification_type() below AND in NOTIFICATION_KINDS
--     (lib/notifications/types.ts); tests/db/notifications.test.ts checks both lists match.
--   * "Assigned" notices are collected while a change is being saved and written when it is
--     saved, so many tasks given to one person at once make ONE summary, whichever screen
--     did it. Nobody is told about work they gave themselves.
--   * The Notifications page's "Deadlines" filter becomes "Due soon" and "Overdue".
--   * Email: one switch per person, "Also email me my notifications" (off). The emails go only
--     to a demo outbox the Admin can read (demo_email_outbox): nothing is really sent.
--   * The 2-day "Due soon" replaces the daily job's 1-day reminder, and the job's "Overdue"
--     notice moves to the 08:00 job.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Who assigned the task
-- ---------------------------------------------------------------------------
alter table public.tasks add column assigned_by uuid references public.profiles (id);
comment on column public.tasks.assigned_by is
  'Who gave the task to its current person. Set by the database at each assignment; null for work the daily job created.';

create or replace function public.set_task_assigned_by()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' or new.assignee_id is distinct from old.assignee_id then
    new.assigned_by := case when new.assignee_id is null then null else public.request_uid() end;
  elsif current_user in ('authenticated', 'anon', 'finapt_jobs') then
    -- nobody changes it by hand
    new.assigned_by := old.assigned_by;
  end if;
  return new;
end;
$$;

create trigger tasks_set_assigned_by
  before insert or update on public.tasks
  for each row execute function public.set_task_assigned_by();

-- ---------------------------------------------------------------------------
-- 2. What a notice is about, and "only once"
-- ---------------------------------------------------------------------------
alter table public.notifications
  add column task_id uuid references public.tasks (id) on delete set null,
  add column task_ids uuid[],
  add column dedupe_key text;
comment on column public.notifications.task_id is 'The task a notice is about (assigned, due soon, overdue).';
comment on column public.notifications.task_ids is 'A summary of several tasks ("You''ve been assigned 12 tasks"): the tasks its link shows.';
comment on column public.notifications.dedupe_key is 'Each notice once: the same task, kind, date and person never make a second one.';

create unique index notifications_dedupe_key_key on public.notifications (dedupe_key);
create index notifications_recipient_read_idx on public.notifications (user_id, read_at, created_at desc);
create index notifications_task_idx on public.notifications (task_id) where task_id is not null;

-- ---------------------------------------------------------------------------
-- 3. The kinds and their types (the same list is in lib/notifications/types.ts)
-- ---------------------------------------------------------------------------
create or replace function public.notification_type(p_kind text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_kind in ('assigned', 'task_assigned', 'tasks_assigned', 'new_repeating_task', 'internal_reminder') then 'assigned'
    when p_kind in ('deadline_soon', 'task_due_soon', 'licence_renewal', 'retainer_renewal', 'fta_follow_up') then 'deadline'
    when p_kind in ('overdue', 'task_overdue', 'past_expected', 'no_update', 'client_not_responding', 'invoice_overdue') then 'overdue'
    when p_kind in ('documents_received') then 'documents'
    when p_kind in ('approval_needed', 'approved', 'sent_back') then 'approval'
    when p_kind in ('proposal_accepted', 'proposal_rejected', 'proposal_expired') then 'proposal'
    when p_kind in ('rule_change', 'rule_confirmed') then 'rule'
    when p_kind in ('import_finished') then 'import'
    else 'other'
  end
$$;

-- "CT Return FY 2025": a task as a notice names it
create or replace function public.task_notice_name(p_task_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select s.short_name || coalesce(' ' || nullif(trim(t.period_label), ''), '')
  from public.tasks t join public.services s on s.id = t.service_id
  where t.id = p_task_id
$$;

-- "due 31 Dec 2026, finish-by" or "due 28 Apr 2027, legal deadline": FinApt's own finish-by
-- date when the Head set one, otherwise the legal deadline (Dubai calendar days)
create or replace function public.task_due_text(p_finish_by date, p_legal date)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when p_finish_by is not null then 'due ' || to_char(p_finish_by, 'FMDD Mon YYYY') || ', finish-by'
    when p_legal is not null then 'due ' || to_char(p_legal, 'FMDD Mon YYYY') || ', legal deadline'
  end
$$;

revoke execute on function public.task_notice_name(uuid), public.task_due_text(date, date) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. "Assigned": one notice per person per save
-- ---------------------------------------------------------------------------
-- Tells each person what they were given in p_task_ids: one task = the full sentence, several =
-- one summary that opens their task list showing exactly those tasks. Never the person who did it.
create or replace function public.notify_tasks_assigned(p_task_ids uuid[], p_by uuid, p_note text default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_by text;
  v_body text;
  v_id uuid;
  v_n integer := 0;
begin
  select full_name into v_by from public.profiles where id = p_by;
  v_body := nullif(concat_ws(' · ', 'Assigned by ' || v_by, nullif(trim(coalesce(p_note, '')), '')), '');
  for r in
    select t.assignee_id as who, array_agg(t.id order by coalesce(t.due_on, t.legal_deadline) nulls last, t.id) as ids
    from public.tasks t
    where t.id = any (p_task_ids) and t.assignee_id is not null and t.assignee_id is distinct from p_by and t.archived_at is null
    group by t.assignee_id
  loop
    if cardinality(r.ids) = 1 then
      insert into public.notifications (user_id, kind, task_id, title, body, link, dedupe_key)
      select r.who, 'task_assigned', t.id,
             'New task assigned: ' || public.task_notice_name(t.id) || ' – ' || c.legal_name
               || coalesce(' (' || public.task_due_text(t.due_on, t.legal_deadline) || ')', ''),
             v_body,
             '/tasks/' || t.id,
             'task_assigned:' || t.id || ':' || r.who || ':' || txid_current()
      from public.tasks t join public.clients c on c.id = t.client_id
      where t.id = r.ids[1]
      on conflict (dedupe_key) do nothing;
    else
      v_id := gen_random_uuid();
      insert into public.notifications (id, user_id, kind, task_ids, title, body, link, dedupe_key)
      values (v_id, r.who, 'tasks_assigned', r.ids,
              'You''ve been assigned ' || cardinality(r.ids) || ' tasks', v_body,
              '/tasks?batch=' || v_id,
              'tasks_assigned:' || r.who || ':' || txid_current())
      on conflict (dedupe_key) do nothing;
    end if;
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;
revoke execute on function public.notify_tasks_assigned(uuid[], uuid, text) from public, anon, authenticated;

-- While a change is being saved, each task given to someone else is noted...
create or replace function public.queue_task_assigned()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := public.request_uid();
begin
  if new.assignee_id is null
     or (tg_op = 'UPDATE' and new.assignee_id is not distinct from old.assignee_id)
     -- assign_tasks() and imports write their own notice
     or current_setting('app.bulk_reassign', true) = 'on'
     -- the daily job: its repeating tasks have their own notice
     or v_actor is null
     -- work you gave yourself
     or new.assignee_id = v_actor
  then
    return null;
  end if;
  perform set_config('app.assigned_queue', coalesce(current_setting('app.assigned_queue', true), '') || new.id::text || ',', true);
  return null;
end;
$$;

-- ...and when the change is saved, the notices are written: one per person.
create or replace function public.flush_task_assigned()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_queue text := coalesce(current_setting('app.assigned_queue', true), '');
  v_ids uuid[];
begin
  if v_queue = '' then
    return null;
  end if;
  perform set_config('app.assigned_queue', '', true);
  select array_agg(distinct x::uuid) into v_ids
  from unnest(string_to_array(v_queue, ',')) as x
  where x <> '';
  perform public.notify_tasks_assigned(v_ids, public.request_uid(), null);
  return null;
end;
$$;
revoke execute on function public.queue_task_assigned(), public.flush_task_assigned() from public, anon, authenticated;

drop trigger tasks_feed_assigned on public.tasks;
drop function public.feed_task_assigned();

create trigger tasks_queue_assigned
  after insert or update of assignee_id on public.tasks
  for each row execute function public.queue_task_assigned();
create constraint trigger tasks_flush_assigned
  after insert or update of assignee_id on public.tasks
  deferrable initially deferred
  for each row execute function public.flush_task_assigned();

-- The Assign window, the Team panel and the assistant: the same function as 20261210000100,
-- with the new notice ("New task assigned: …", or "You've been assigned 12 tasks").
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
  v_one uuid;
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

  -- the person hears about it once; never about what they did themselves
  if p_assignee is distinct from auth.uid() then
    if cardinality(v_moved) > 0 then
      -- one task: its sentence already says the date; several: the summary says the finish-by date
      v_body := nullif(concat_ws(' · ',
        case when cardinality(v_moved) > 1 then 'Finish by ' || to_char(p_due_on, 'FMDD Mon YYYY') end,
        case p_priority when 'high' then 'High priority' when 'urgent' then 'Urgent' end,
        v_note), '');
      perform public.notify_tasks_assigned(v_moved, auth.uid(), v_body);
    elsif v_changed > 0 or v_note is not null then
      v_body := nullif(concat_ws(' · ',
        'Finish by ' || to_char(p_due_on, 'FMDD Mon YYYY'),
        case p_priority when 'high' then 'High priority' when 'urgent' then 'Urgent' end,
        v_note), '');
      v_one := v_ids[1];
      insert into public.notifications (user_id, kind, task_id, task_ids, title, body, link)
      values (p_assignee, 'assigned',
              case when cardinality(v_ids) = 1 then v_one end,
              case when cardinality(v_ids) > 1 then v_ids end,
              case when cardinality(v_ids) = 1 then 'Changed: ' || public.task_label(v_one) else 'Changed: ' || cardinality(v_ids) || ' of your tasks' end,
              v_body,
              case when cardinality(v_ids) = 1 then '/tasks/' || v_one else '/my-work' end);
    end if;
  end if;

  return greatest(v_changed, case when v_note is not null then cardinality(v_ids) else 0 end);
end;
$$;

revoke execute on function public.assign_tasks(uuid[], uuid, date, boolean, text, text) from public, anon;
grant execute on function public.assign_tasks(uuid[], uuid, date, boolean, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. The filters: "Deadlines" becomes "Due soon" and "Overdue"
-- ---------------------------------------------------------------------------
create or replace function public.notification_group(p_type text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_type
    when 'assigned' then 'assigned'
    when 'deadline' then 'due_soon'
    when 'overdue' then 'overdue'
    when 'documents' then 'clients'
    when 'proposal' then 'clients'
    when 'approval' then 'approvals'
    else 'system'
  end
$$;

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
    'due_soon', count(*) filter (where grp = 'due_soon'),
    'overdue', count(*) filter (where grp = 'overdue'),
    'clients', count(*) filter (where grp = 'clients'),
    'approvals', count(*) filter (where grp = 'approvals'),
    'system', count(*) filter (where grp = 'system')
  ) from mine
$$;

-- ---------------------------------------------------------------------------
-- 6. Email: one switch per person, off unless they switch it on
-- ---------------------------------------------------------------------------
alter table public.profiles add column email_notifications boolean not null default false;
comment on column public.profiles.email_notifications is
  '"Also email me my notifications" (off). For now the emails only go to the demo outbox (demo_email_outbox): nothing is sent.';

-- Each type is now "off" or "in the app"; the old email choices become "in the app".
update public.notification_settings set delivery = 'app' where delivery in ('daily', 'instant');
alter table public.notification_settings drop constraint notification_settings_delivery_check;
alter table public.notification_settings add constraint notification_settings_delivery_check check (delivery in ('off', 'app'));

-- Each person switches their own, and only their own.
create or replace function public.set_my_email_notifications(p_on boolean)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.profiles set email_notifications = coalesce(p_on, false)
  where id = auth.uid() and public.is_staff();
$$;
revoke execute on function public.set_my_email_notifications(boolean) from public, anon;
grant execute on function public.set_my_email_notifications(boolean) to authenticated;

-- The settings, applied as each entry is written: "off" = not kept; the email switch = an email.
create or replace function public.apply_notification_settings()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_type text := public.notification_type(new.kind);
begin
  if new.user_id is null then
    -- for everyone: each person's own "off" hides it (see the select policy)
    if exists (
      select 1 from public.profiles p
      where p.email_notifications and p.active and p.archived_at is null
        and not exists (select 1 from public.notification_settings s where s.user_id = p.id and s.type = v_type and s.delivery = 'off')
    ) then
      new.instant_email := 'waiting';
    end if;
    return new;
  end if;

  if exists (select 1 from public.notification_settings s where s.user_id = new.user_id and s.type = v_type and s.delivery = 'off') then
    return null; -- switched off: nothing is written
  end if;
  if exists (select 1 from public.profiles p where p.id = new.user_id and p.email_notifications and p.active and p.archived_at is null) then
    new.instant_email := 'waiting';
  end if;
  return new;
end;
$$;

-- Takes the waiting ones, once (two servers at the same moment never get the same entry). One row
-- per person to email. Entries older than two days are only marked done: they are still in the app.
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
  join public.profiles p on p.active and p.archived_at is null and p.email_notifications and (
    p.id = c.user_id
    or (c.user_id is null and c.created_at >= p.created_at and not exists (
      select 1 from public.notification_settings s where s.user_id = p.id and s.type = c.type and s.delivery = 'off'
    ))
  )
  where c.created_at > now() - interval '2 days'
  order by p.id, c.created_at, c.id
$$;
revoke execute on function public.claim_instant_notifications() from public, anon, authenticated;
grant execute on function public.claim_instant_notifications() to service_role;

-- ---------------------------------------------------------------------------
-- 7. The demo sender's outbox: saved, never sent. The Admin reads it in Settings.
-- ---------------------------------------------------------------------------
create table public.demo_email_outbox (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid references public.profiles (id),
  to_address text not null,
  subject text not null,
  body_text text not null,
  body_html text,
  -- only the demo sender writes here; the real one (Microsoft 365) comes later
  sender text not null default 'demo' check (sender = 'demo'),
  notification_ids uuid[] not null default '{}',
  dedupe_key text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);
comment on table public.demo_email_outbox is
  'The demo email sender: notification emails people asked for, saved here and NEVER sent. The Admin reads them in Settings.';
create index demo_email_outbox_created_idx on public.demo_email_outbox (created_at desc);

create trigger demo_email_outbox_set_updated_at
  before update on public.demo_email_outbox
  for each row execute function public.set_updated_at();
create trigger demo_email_outbox_no_delete
  before delete on public.demo_email_outbox
  for each row execute function public.prevent_hard_delete();

alter table public.demo_email_outbox enable row level security;
revoke all on public.demo_email_outbox from anon, authenticated, service_role;
-- the Admin reads it; only the server (service role) writes it
grant select on public.demo_email_outbox to authenticated;
grant select, insert on public.demo_email_outbox to service_role;
create trigger demo_email_outbox_no_truncate before truncate on public.demo_email_outbox
  for each statement execute function public.refuse_truncate();
create policy demo_email_outbox_admin_read on public.demo_email_outbox
  for select to authenticated using ((select public.is_admin()));

-- ---------------------------------------------------------------------------
-- 8. The daily job's 1-day reminder is replaced by the 2-day "Due soon" notice
--    (lib/jobs/daily.ts also ignores any reminder day of 2 or less from now on)
-- ---------------------------------------------------------------------------
update public.settings
set value = coalesce((select jsonb_agg(d) from jsonb_array_elements(value) as d where (d #>> '{}')::numeric > 2), '[]'::jsonb),
    description = 'Days before a legal deadline. The last 2 days (and overdue work) get the "Due soon" and "Overdue" notices at 08:00, so 2 or fewer is ignored here.'
where key = 'staff_deadline_reminder_days';

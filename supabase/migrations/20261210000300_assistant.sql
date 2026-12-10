-- =============================================================================
-- FinApt's own assistant (no outside AI): chat + log, the guide it answers from, internal
-- reminders, undo, and a "done via the assistant" mark in the audit log.
--
-- The assistant has NO rights of its own. It runs as the logged-in person through the same
-- functions and row rules as the screens, so it can never do more than they can by hand.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. "Done via the assistant" in the audit log
-- ---------------------------------------------------------------------------
alter table public.audit_log add column via text check (via in ('assistant'));
comment on column public.audit_log.via is '''assistant'' = the person confirmed this change in the assistant.';

-- The app's server sends one extra header with a change the person confirmed in the assistant.
create or replace function public.request_via()
returns text
language plpgsql
stable
set search_path = ''
as $$
begin
  return case when nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-finapt-via' = 'assistant' then 'assistant' end;
exception when others then
  return null; -- a header must never stop a change from being logged
end;
$$;
revoke execute on function public.request_via() from public, anon, authenticated;

-- the same function as 20261121000100, plus `via`
create or replace function public.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_before jsonb;
  v_after jsonb;
  v_action text;
  v_id uuid;
begin
  if tg_op in ('UPDATE', 'DELETE') then
    v_old := to_jsonb(old) - 'updated_at';
  end if;
  if tg_op in ('UPDATE', 'INSERT') then
    v_new := to_jsonb(new) - 'updated_at';
  end if;

  -- Never copy full identity numbers into the audit log.
  if tg_table_name = 'client_identity' then
    if v_old is not null then
      v_old := v_old
        || jsonb_build_object('emirates_id_no', public.mask_identity_number(v_old ->> 'emirates_id_no', 'emirates_id'))
        || jsonb_build_object('passport_no', public.mask_identity_number(v_old ->> 'passport_no', 'passport'));
    end if;
    if v_new is not null then
      v_new := v_new
        || jsonb_build_object('emirates_id_no', public.mask_identity_number(v_new ->> 'emirates_id_no', 'emirates_id'))
        || jsonb_build_object('passport_no', public.mask_identity_number(v_new ->> 'passport_no', 'passport'));
    end if;
  end if;

  if tg_op = 'INSERT' then
    v_id := (v_new ->> 'id')::uuid;
    v_after := v_new;
    v_action := 'create';
  elsif tg_op = 'DELETE' then
    v_id := (v_old ->> 'id')::uuid;
    v_before := v_old;
    v_action := 'delete';
  else
    v_id := (v_new ->> 'id')::uuid;
    select jsonb_object_agg(o.key, o.value) into v_before
      from jsonb_each(v_old) o
      where v_new -> o.key is distinct from o.value;
    select jsonb_object_agg(n.key, n.value) into v_after
      from jsonb_each(v_new) n
      where v_old -> n.key is distinct from n.value;
    if v_after is null then
      return null; -- nothing really changed
    end if;
    v_action := case
      when v_after ? 'archived_at' and v_after ->> 'archived_at' is not null then 'archive'
      when v_after ? 'archived_at' then 'restore'
      when v_after ? 'stage' then 'stage_change'
      when v_after ? 'assignee_id' or v_after ? 'owner_id' then 'reassign'
      when (v_after ? 'approved_by' and v_after ->> 'approved_by' is not null)
        or (v_after ? 'confirmed_by_tax_team' and (v_after ->> 'confirmed_by_tax_team')::boolean)
        or (v_after ? 'reviewer_signed_off_at' and v_after ->> 'reviewer_signed_off_at' is not null)
        or (v_after ? 'status' and v_after ->> 'status' = 'approved') then 'approve'
      else 'update'
    end;
  end if;

  insert into public.audit_log (user_id, entity, entity_id, action, before, after, via)
  values (auth.uid(), tg_table_name, v_id, v_action, v_before, v_after, public.request_via());
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Internal reminders: "please look at this task" to a colleague (the task page's
--    "Send a reminder" button and the assistant both use these)
-- ---------------------------------------------------------------------------
alter table public.notifications add column sent_by uuid references public.profiles (id);
comment on column public.notifications.sent_by is 'The colleague who sent it (internal reminders only).';

-- Any staff member may remind any colleague about a task. It changes nothing on the task except a
-- comment in its history, and it never goes to a client.
create or replace function public.send_internal_reminder(p_task_id uuid, p_person uuid, p_note text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_from text;
  v_to text;
  v_note text := nullif(left(trim(coalesce(p_note, '')), 500), '');
  v_id uuid;
begin
  if not public.is_staff() then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.tasks where id = p_task_id and archived_at is null) then
    raise exception 'Task not found.' using errcode = 'P0002';
  end if;
  select full_name into v_to from public.profiles where id = p_person and active and archived_at is null;
  if v_to is null then
    raise exception 'Choose an active staff member.' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.notifications
    where user_id = p_person and sent_by = v_me and link = '/tasks/' || p_task_id and archived_at is null and created_at > now() - interval '10 minutes'
  ) then
    raise exception 'You reminded % about this task a moment ago.', v_to using errcode = '23514';
  end if;
  select full_name into v_from from public.profiles where id = v_me;
  insert into public.notifications (user_id, kind, title, body, link, sent_by)
  values (p_person, 'internal_reminder', 'Reminder from ' || v_from || ': ' || public.task_label(p_task_id), v_note, '/tasks/' || p_task_id, v_me)
  returning id into v_id;
  insert into public.task_comments (task_id, user_id, body)
  values (p_task_id, v_me, 'Reminder sent to ' || v_to || coalesce(': ' || v_note, ''));
  return v_id; -- null when that person has switched this type of notification off
end;
$$;

-- Take a reminder back: only the sender, and only while it hasn't been read.
create or replace function public.undo_internal_reminder(p_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n integer;
begin
  update public.notifications set archived_at = now()
  where id = any (p_ids) and sent_by = auth.uid() and kind = 'internal_reminder' and read_at is null and archived_at is null;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- reminders are about your work: the "Assigned to me" filter and setting
create or replace function public.notification_type(p_kind text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_kind in ('assigned', 'new_repeating_task', 'internal_reminder') then 'assigned'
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

-- ---------------------------------------------------------------------------
-- 3. Undo an assignment: every task goes back to what it was, unless someone changed it since
-- ---------------------------------------------------------------------------
-- p_before: [{id, assignee_id, due_on, priority}] as it was; p_assignee: who it was given to.
create or replace function public.undo_assign_tasks(p_before jsonb, p_assignee uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_moved integer := 0;
  v_n integer;
begin
  if not public.is_head_or_admin() then
    raise exception 'Only the Head of department or an Admin can assign work.' using errcode = '42501';
  end if;
  perform set_config('app.bulk_reassign', 'on', true);
  for r in select * from jsonb_to_recordset(p_before) as x (id uuid, assignee_id uuid, due_on date, priority text) loop
    update public.tasks t
    set assignee_id = r.assignee_id, due_on = r.due_on, priority = coalesce(r.priority, 'normal'), last_update_at = now()
    where t.id = r.id and t.assignee_id = p_assignee and t.archived_at is null and t.filed_at is null and t.status not in ('done', 'closed', 'skipped');
    get diagnostics v_n = row_count;
    v_moved := v_moved + v_n;
  end loop;
  perform set_config('app.bulk_reassign', 'off', true);
  if v_moved = 0 then
    return 0;
  end if;

  if p_assignee <> auth.uid() and exists (select 1 from jsonb_to_recordset(p_before) as x (assignee_id uuid) where x.assignee_id is distinct from p_assignee) then
    insert into public.notifications (user_id, kind, title, link)
    values (p_assignee, 'assigned', 'Undone: ' || v_moved || case when v_moved = 1 then ' task is' else ' tasks are' end || ' no longer assigned to you', '/my-work');
  end if;
  for r in
    select x.assignee_id as who, count(*) as n from jsonb_to_recordset(p_before) as x (assignee_id uuid)
    where x.assignee_id is not null and x.assignee_id <> p_assignee and x.assignee_id <> auth.uid() group by 1
  loop
    insert into public.notifications (user_id, kind, title, link)
    values (r.who, 'assigned', 'Yours again: ' || r.n || case when r.n = 1 then ' task' else ' tasks' end, '/my-work');
  end loop;
  return v_moved;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. The chat and the log: one row per question
-- ---------------------------------------------------------------------------
create table public.assistant_turns (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default public.request_uid() references public.profiles (id),
  question text not null check (length(question) <= 2000),
  page text,
  -- which layer understood it: our own patterns, or the local model on our server
  engine text not null default 'commands' check (engine in ('commands', 'model')),
  understood jsonb,               -- what it took the question to mean
  reply jsonb not null,           -- what it answered
  draft jsonb,                    -- what it is still asking about (or is ready to do)
  action jsonb,                   -- the change on the Confirm card
  outcome text not null check (outcome in (
    'answered', 'asked', 'proposed', 'not_understood', 'no_answer', 'refused',
    'confirmed', 'done', 'failed', 'cancelled', 'undone')),
  result jsonb,                   -- what happened after Confirm, and what Undo needs
  decided_at timestamptz,         -- Confirm or Cancel pressed
  cleared_at timestamptz,         -- "Clear chat": gone from the chat, kept in the log
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);
create index assistant_turns_user_idx on public.assistant_turns (user_id, created_at desc);
create index assistant_turns_outcome_idx on public.assistant_turns (outcome, created_at desc);

create trigger assistant_turns_set_updated_at before update on public.assistant_turns
  for each row execute function public.set_updated_at();
create trigger assistant_turns_no_delete before delete on public.assistant_turns
  for each row execute function public.prevent_hard_delete();

alter table public.assistant_turns enable row level security;
revoke all on public.assistant_turns from anon, authenticated;
grant select, insert on public.assistant_turns to authenticated;
-- the question, what it understood and the action on the card can't be changed afterwards
grant update (outcome, result, decided_at, cleared_at) on public.assistant_turns to authenticated;
grant all on public.assistant_turns to service_role;
revoke truncate on public.assistant_turns from service_role;
create trigger assistant_turns_no_truncate before truncate on public.assistant_turns
  for each statement execute function public.refuse_truncate();

-- your own chat; the Admin also reads everyone's, for the "Assistant log"
create policy assistant_turns_select on public.assistant_turns
  for select to authenticated using (((select public.is_staff()) and user_id = (select auth.uid())) or (select public.is_admin()));
create policy assistant_turns_insert on public.assistant_turns
  for insert to authenticated with check ((select public.is_staff()) and user_id = (select auth.uid()));
create policy assistant_turns_update on public.assistant_turns
  for update to authenticated
  using ((select public.is_staff()) and user_id = (select auth.uid()))
  with check ((select public.is_staff()) and user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- 5. What it reads: the guide, the tax rules and the services, in small parts with a
--    "meaning" vector made by the local model (npm run assistant:index)
-- ---------------------------------------------------------------------------
create schema if not exists extensions;
create extension if not exists vector with schema extensions;
grant usage on schema extensions to authenticated, service_role;
-- Our own rule "new functions are for nobody until granted" (20261121001600) may also cover the
-- extension's functions: staff need them to compare a question with the guide.
do $$
declare
  v_f text;
begin
  for v_f in
    select p.oid::regprocedure::text
    from pg_catalog.pg_proc p
    join pg_catalog.pg_depend d on d.objid = p.oid and d.classid = 'pg_catalog.pg_proc'::regclass and d.deptype = 'e'
    join pg_catalog.pg_extension e on e.oid = d.refobjid and e.extname = 'vector'
    where not has_function_privilege('authenticated', p.oid, 'execute')
  loop
    execute 'grant execute on function ' || v_f || ' to authenticated, service_role';
  end loop;
end;
$$;

create table public.assistant_chunks (
  id uuid primary key default gen_random_uuid(),
  source text not null check (source in ('guide', 'checklist', 'rule', 'service')),
  ref text not null,              -- guide: file#heading; rule: its key; service: its code
  title text not null,
  heading text not null default '',
  body text not null,
  link text,
  pages text[] not null default '{}', -- guide: the addresses it explains
  sort_order integer not null default 0,
  content_hash text not null,
  embedding extensions.vector(768), -- null until a local model has read it
  embedding_model text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  unique (source, ref)
);
comment on table public.assistant_chunks is 'Made by npm run assistant:index. Rules and services are only FOUND here: what the assistant says about them is read from tax_rules and services at that moment.';

create trigger assistant_chunks_set_updated_at before update on public.assistant_chunks
  for each row execute function public.set_updated_at();
create trigger assistant_chunks_no_delete before delete on public.assistant_chunks
  for each row execute function public.prevent_hard_delete();

alter table public.assistant_chunks enable row level security;
revoke all on public.assistant_chunks from anon, authenticated;
grant select on public.assistant_chunks to authenticated; -- written only by the index script
grant all on public.assistant_chunks to service_role;
revoke truncate on public.assistant_chunks from service_role;
create trigger assistant_chunks_no_truncate before truncate on public.assistant_chunks
  for each statement execute function public.refuse_truncate();
-- the go-live checklist is for the Head and the Admin
create policy assistant_chunks_select on public.assistant_chunks
  for select to authenticated using ((select public.is_staff()) and (source <> 'checklist' or (select public.is_head_or_admin())));

-- the parts closest in meaning to a question (its vector made by the same local model)
create or replace function public.match_assistant_chunks(p_embedding text, p_model text, p_limit integer default 8)
returns table (id uuid, source text, ref text, similarity double precision)
language sql
stable
set search_path = ''
as $$
  select c.id, c.source, c.ref, 1 - (c.embedding operator(extensions.<=>) p_embedding::extensions.vector(768))
  from public.assistant_chunks c
  where c.archived_at is null and c.embedding is not null and c.embedding_model = p_model
  order by c.embedding operator(extensions.<=>) p_embedding::extensions.vector(768)
  limit least(greatest(p_limit, 1), 30)
$$;

revoke execute on function
  public.send_internal_reminder(uuid, uuid, text),
  public.undo_internal_reminder(uuid[]),
  public.undo_assign_tasks(jsonb, uuid),
  public.match_assistant_chunks(text, text, integer)
from public, anon;
grant execute on function
  public.send_internal_reminder(uuid, uuid, text),
  public.undo_internal_reminder(uuid[]),
  public.undo_assign_tasks(jsonb, uuid),
  public.match_assistant_chunks(text, text, integer)
to authenticated;

-- ---------------------------------------------------------------------------
-- 6. On / off (Settings → General, Admin only)
-- ---------------------------------------------------------------------------
insert into public.settings (key, value, label, description, category)
values ('assistant_enabled', 'true'::jsonb, 'Assistant', 'The help panel on every page. Off = nobody sees it. It never uses an outside AI service.', 'assistant')
on conflict (key) do nothing;

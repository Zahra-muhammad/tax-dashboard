-- =============================================================================
-- A document ticks its own line on the checklist (user, 10 Dec 2026).
--
-- Two moments:
--   1. A document is uploaded: tick_checklist_for_document() ticks the line it answers on the
--      client's open work.
--   2. New work starts and the client's file already holds the document: the line starts
--      ticked (a trade licence doesn't have to be asked for twice).
--
-- Careful on purpose, because a wrong tick means nobody asks the client for the paper:
--   * Only lines that clearly name one of our document types. Everything else is ticked by hand.
--   * One document answers one line of a task: the owner's passport doesn't also tick the
--     signatory's.
--   * Papers of a period or a case (financial statements, bank statements, FTA letters, tax
--     certificates) count only for the task they were attached to, or when just one open
--     task asks for them. They are never taken from the file for new work.
--   * "Updated ..." lines need a new upload. An expired document ticks nothing.
--   * Every tick can be taken off by hand, and is in the audit log like any other.
-- =============================================================================

-- Which document types answer a checklist line.
--   types:      any one of these (all of them when needs_all)
--   whole_client: one document serves every open task of the client
--   from_file:  an older document on the client's file is good enough for new work
create or replace function public.checklist_document_types(
  p_label text,
  out types text[], out needs_all boolean, out whole_client boolean, out from_file boolean
)
language plpgsql
immutable
set search_path = ''
as $$
declare
  l text := lower(coalesce(p_label, ''));
begin
  types := null;
  needs_all := false;
  whole_client := true;
  if l ~ 'cancellation|liquidation|cessation of|signatory''s documents|shareholder documents' then
    null;
  elsif l ~ 'trade licen[cs]e' then
    types := array['Trade License'];
  elsif l ~ 'passport' and l ~ 'emirates id' then
    types := array['Passport', 'Emirates ID'];
    needs_all := l ~ 'passport and emirates id|emirates id and passport';
  elsif l ~ 'passport' then
    types := array['Passport'];
  elsif l ~ 'emirates id' then
    types := array['Emirates ID'];
  elsif l ~ '\m(moa|aoa)\M|(memorandum|articles) of association' then
    types := array['MOA', 'AOA'];
  elsif l ~ 'certificate of incorporation' then
    types := array['Certificate of Incorporation'];
  elsif l ~ 'ejari|lease agreement|tenancy contract' then
    types := array['Lease Agreement / Ejari'];
  elsif l ~ 'power of attorney' then
    types := array['Power of Attorney'];
    whole_client := false;
  elsif l ~ '(vat|tax) registration certificate' then
    types := array['Tax Registration Certificate'];
    whole_client := false;
  elsif l ~ '^(audited |relevant )?financial statements' and l !~ 'multiple years|constituent' then
    types := array['Financial Statements'];
    whole_client := false;
  elsif l ~ '^bank statements?' then
    types := array['Bank Statement'];
    whole_client := false;
  elsif l ~ 'fta correspondence|correspondence with (the )?fta' then
    types := array['FTA Correspondence'];
    whole_client := false;
  end if;
  from_file := types is not null and whole_client and l !~ '^updated';
end;
$$;

-- Does the client's file hold a usable document of this type that no other line of the task uses?
create or replace function public.free_document_for_task(p_client_id uuid, p_task_id uuid, p_types text[])
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select d.id
  from public.client_documents d
  where d.client_id = p_client_id
    and d.doc_type = any (p_types)
    and d.archived_at is null
    and (d.expiry_date is null or d.expiry_date >= public.dubai_today())
    and not exists (
      select 1 from public.task_checklist k
      where k.task_id = p_task_id and k.document_id = d.id and k.archived_at is null
    )
  order by d.received_at desc, d.id
  limit 1
$$;
revoke execute on function public.free_document_for_task(uuid, uuid, text[]) from public, anon, authenticated;

-- 1. After an upload. Runs as the app's server does, for the person who uploaded the file.
create or replace function public.tick_checklist_for_document(p_document_id uuid)
returns table (item_id uuid, item_task_id uuid, item_label text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_doc public.client_documents;
  v_task record;
  v_item record;
  v_need record;
  v_type text;
  v_ok boolean;
  v_hits uuid[] := '{}';       -- one line per task, at most
  v_shared boolean[] := '{}';  -- does that line's document serve the whole client?
  i integer;
begin
  if not public.is_staff() then
    raise exception 'Only FinApt staff can do this.' using errcode = '42501';
  end if;
  select * into v_doc from public.client_documents where id = p_document_id and archived_at is null;
  if not found then
    raise exception 'A document is needed to tick the checklist.' using errcode = 'P0002';
  end if;
  if v_doc.uploaded_by is distinct from auth.uid() and not public.is_head_or_admin() then
    raise exception 'Only the person who uploaded the document can do this.' using errcode = '42501';
  end if;
  if v_doc.expiry_date is not null and v_doc.expiry_date < public.dubai_today() then
    return;
  end if;

  for v_task in
    select t.id from public.tasks t
    where t.client_id = v_doc.client_id
      and t.archived_at is null and t.filed_at is null
      and t.status in ('open', 'waiting_on_client', 'with_fta')
      and not exists (select 1 from public.task_checklist k where k.task_id = t.id and k.document_id = v_doc.id)
    order by t.created_at, t.id
  loop
    for v_item in
      select k.id, k.label from public.task_checklist k
      where k.task_id = v_task.id and k.kind = 'document' and not k.received and k.archived_at is null
      order by k.sort_order, k.id
    loop
      select * into v_need from public.checklist_document_types(v_item.label);
      continue when v_need.types is null or not (v_doc.doc_type = any (v_need.types));
      continue when not v_need.whole_client and v_doc.task_id is not null and v_doc.task_id <> v_task.id;
      v_ok := true;
      if v_need.needs_all then
        foreach v_type in array v_need.types loop
          if v_type <> v_doc.doc_type and public.free_document_for_task(v_doc.client_id, v_task.id, array[v_type]) is null then
            v_ok := false;
          end if;
        end loop;
      end if;
      if v_ok then
        v_hits := v_hits || v_item.id;
        v_shared := v_shared || v_need.whole_client;
        exit;
      end if;
    end loop;
  end loop;

  for i in 1 .. coalesce(array_length(v_hits, 1), 0) loop
    -- a period's paper, not attached to a task, and several tasks ask for it: a person decides
    continue when not v_shared[i] and v_doc.task_id is null
      and (select count(*) from unnest(v_shared) s where not s) > 1;
    return query
      update public.task_checklist k
      set received = true, received_at = now(), document_id = v_doc.id
      where k.id = v_hits[i]
      returning k.id, k.task_id, k.label;
  end loop;
end;
$$;
revoke execute on function public.tick_checklist_for_document(uuid) from public, anon;
grant execute on function public.tick_checklist_for_document(uuid) to authenticated;

-- 2. New work: what the client's file already holds starts ticked. Only for a person's action
--    (the daily job's repeats are returns, which need new papers every period).
create or replace function public.fill_checklist_from_file()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_client uuid;
  v_need record;
  v_type text;
  v_doc uuid;
begin
  if new.received or new.kind <> 'document' or public.request_uid() is null then
    return new;
  end if;
  select * into v_need from public.checklist_document_types(new.label);
  if not v_need.from_file then
    return new;
  end if;
  select client_id into v_client from public.tasks where id = new.task_id;
  if v_need.needs_all then
    foreach v_type in array v_need.types loop
      v_doc := public.free_document_for_task(v_client, new.task_id, array[v_type]);
      if v_doc is null then
        return new;
      end if;
    end loop;
  else
    v_doc := public.free_document_for_task(v_client, new.task_id, v_need.types);
  end if;
  if v_doc is not null then
    new.received := true;
    new.received_at := now();
    new.document_id := v_doc;
  end if;
  return new;
end;
$$;
revoke execute on function public.fill_checklist_from_file() from public, anon, authenticated;

create trigger task_checklist_fill_from_file
  before insert on public.task_checklist
  for each row execute function public.fill_checklist_from_file();

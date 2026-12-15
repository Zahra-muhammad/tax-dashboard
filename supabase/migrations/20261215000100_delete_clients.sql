-- =============================================================================
-- Deleting clients (the user, 15 Dec 2026: "make option to delete the clients too").
--
-- This changes the brief's "no one can hard-delete clients" in one place only:
--   * only an Admin, and only through delete_clients() below. A plain DELETE is still
--     refused for everyone (staff, the service role, the daily job);
--   * only a client with NO tax records: no invoice issued, no payment, no return filed,
--     no finished work, no approved calculation and no proposal sent. Those records must be
--     kept (corporate tax: 7 years), so such a client can only be archived;
--   * the client goes with everything attached (contacts, open work, drafts, documents),
--     all or nothing. The audit log keeps a "delete" row for each, with who did it.
-- The app removes the deleted clients' stored files (the function returns their paths).
-- =============================================================================

-- 1. The no-delete guard lets delete_clients() through, and nothing else new.
--    The setting is turned on inside that function only; the roles the app and the
--    daily job use are refused even if they set it themselves.
create or replace function public.prevent_hard_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user not in ('authenticated', 'anon', 'service_role', 'finapt_jobs')
     and (
       (current_setting('app.allow_hard_delete', true) = 'on'
        and exists (select 1 from public.demo_rows d where d.row_id = old.id))
       or current_setting('app.deleting_clients', true) = 'on'
     ) then
    return old;
  end if;
  raise exception 'Records in "%" cannot be deleted. Archive them instead.', tg_table_name
    using errcode = '42501';
end;
$$;

-- 2. Why a client can't be deleted (null = it can).
create or replace function public.client_delete_blockers(p_client_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select string_agg(why, ', ' order by n)
  from (
    select 1 as n, 'an invoice was issued' as why
     where exists (select 1 from public.invoices i where i.client_id = p_client_id and (i.issued_at is not null or i.invoice_no is not null))
    union all
    select 2, 'a payment was recorded'
     where exists (select 1 from public.payments p join public.invoices i on i.id = p.invoice_id where i.client_id = p_client_id)
    union all
    select 3, 'a return was filed'
     where exists (select 1 from public.tasks t where t.client_id = p_client_id and t.filed_at is not null)
    union all
    select 4, 'work was finished'
     where exists (select 1 from public.tasks t where t.client_id = p_client_id and t.status in ('done', 'closed'))
    union all
    select 5, 'a calculation was approved'
     where exists (select 1 from public.calculations k where k.client_id = p_client_id and (k.status = 'approved' or k.reviewed_by is not null))
    union all
    select 6, 'a proposal was sent to the client'
     where exists (select 1 from public.proposals p where p.client_id = p_client_id and (p.sent_at is not null or p.status in ('sent', 'accepted', 'rejected', 'expired')))
  ) w
$$;

-- 3. Deletes the clients, with everything attached. Returns the paths of their stored files.
create or replace function public.delete_clients(p_client_ids uuid[])
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ids uuid[];
  v_blocked text;
  v_tasks uuid[];
  v_proposals uuid[];
  v_invoices uuid[];
  v_outbox uuid[];
  v_calcs uuid[];
  v_docs uuid[];
  v_files text[];
begin
  if not public.is_admin() then
    raise exception 'Only an Admin can delete clients.' using errcode = '42501';
  end if;
  select coalesce(array_agg(distinct c.id), '{}') into v_ids from public.clients c where c.id = any(p_client_ids);
  if cardinality(v_ids) = 0 or cardinality(v_ids) <> (select count(distinct x) from unnest(p_client_ids) x) then
    raise exception 'Some of these clients don''t exist. Nothing was deleted.' using errcode = 'P0002';
  end if;

  select string_agg(format('%s (%s)', c.legal_name, public.client_delete_blockers(c.id)), '; ' order by c.legal_name)
    into v_blocked
    from public.clients c
   where c.id = any(v_ids) and public.client_delete_blockers(c.id) is not null;
  if v_blocked is not null then
    raise exception 'Nothing was deleted. These clients have tax records, which must be kept, so they can only be archived: %', v_blocked
      using errcode = '42501';
  end if;

  select coalesce(array_agg(id), '{}') into v_tasks from public.tasks where client_id = any(v_ids);
  select coalesce(array_agg(id), '{}') into v_proposals from public.proposals where client_id = any(v_ids);
  select coalesce(array_agg(id), '{}') into v_invoices from public.invoices where client_id = any(v_ids) or task_id = any(v_tasks) or proposal_id = any(v_proposals);
  select coalesce(array_agg(id), '{}') into v_calcs from public.calculations where client_id = any(v_ids) or task_id = any(v_tasks);
  select coalesce(array_agg(id), '{}') into v_outbox from public.email_outbox
   where client_id = any(v_ids) or task_id = any(v_tasks) or invoice_id = any(v_invoices) or proposal_id = any(v_proposals);
  select coalesce(array_agg(id), '{}'), coalesce(array_agg(file_path) filter (where file_path is not null), '{}')
    into v_docs, v_files
    from public.client_documents where client_id = any(v_ids) or task_id = any(v_tasks);

  -- other clients keep going; they just aren't in this group any more
  update public.clients set parent_client_id = null where parent_client_id = any(v_ids) and not (id = any(v_ids));
  update public.proposals set renewed_from_id = null where renewed_from_id = any(v_proposals) and not (id = any(v_proposals));

  perform set_config('app.deleting_clients', 'on', true);
  delete from public.reminders where client_id = any(v_ids) or task_id = any(v_tasks) or invoice_id = any(v_invoices) or email_outbox_id = any(v_outbox);
  delete from public.email_outbox where id = any(v_outbox);
  delete from public.calculation_lines where calculation_id = any(v_calcs);
  delete from public.calculations where id = any(v_calcs);
  delete from public.task_checklist where task_id = any(v_tasks) or document_id = any(v_docs);
  delete from public.task_comments where task_id = any(v_tasks);
  delete from public.communications where client_id = any(v_ids) or task_id = any(v_tasks);
  delete from public.client_documents where id = any(v_docs);
  delete from public.invoices where id = any(v_invoices);
  delete from public.tasks where id = any(v_tasks);
  delete from public.recurrences where client_id = any(v_ids);
  delete from public.proposal_lines where proposal_id = any(v_proposals);
  delete from public.proposals where id = any(v_proposals);
  delete from public.client_account_mappings where client_id = any(v_ids);
  delete from public.client_contacts where client_id = any(v_ids);
  delete from public.client_identity where client_id = any(v_ids);
  delete from public.einvoicing_engagements where client_id = any(v_ids);
  delete from public.clients where id = any(v_ids);
  perform set_config('app.deleting_clients', 'off', true);

  -- notifications that point at them would only open "couldn't find that page"
  update public.notifications n set archived_at = now()
   where n.archived_at is null and n.link is not null
     and exists (select 1 from unnest(v_ids || v_tasks || v_proposals || v_invoices) x where position(x::text in n.link) > 0);

  return v_files;
end;
$$;

revoke all on function public.client_delete_blockers(uuid) from public, anon;
revoke all on function public.delete_clients(uuid[]) from public, anon;
grant execute on function public.client_delete_blockers(uuid) to authenticated;
grant execute on function public.delete_clients(uuid[]) to authenticated;

-- =============================================================================
-- Triggers, Row Level Security and grants for every table.
-- Read this file to see exactly who can do what.
--
--   Admin  : everything, including settings and tax rules
--   Head   : all clients and tasks, reassign work, approve, confirm tax rules
--   Staff  : all clients; work on their own tasks; create clients and proposals;
--            can't delete or archive anything, can't change settings
--   Nobody : hard-deletes records, edits the audit log, edits an issued invoice
--   Anonymous visitors: nothing at all
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. updated_at on every table
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'profiles', 'audit_log', 'demo_rows', 'number_counters', 'job_runs', 'login_attempts',
    'settings', 'public_holidays', 'tax_rules',
    'clients', 'client_identity', 'client_contacts', 'client_documents', 'communications',
    'tracker_types', 'services', 'service_checklist_items', 'deadline_rules', 'recurrences',
    'tasks', 'task_checklist', 'task_comments', 'reminders', 'notifications', 'notification_reads',
    'proposals', 'proposal_lines', 'bundles', 'bundle_items', 'invoices', 'credit_notes', 'payments',
    'einvoicing_engagements', 'calculations', 'calculation_lines', 'email_templates', 'email_outbox'
  ] loop
    execute format(
      'create trigger %I before update on public.%I for each row execute function public.set_updated_at()',
      t || '_set_updated_at', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Audit log on every table that holds business or configuration data
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'profiles', 'settings', 'public_holidays', 'tax_rules',
    'clients', 'client_identity', 'client_contacts', 'client_documents', 'communications',
    'tracker_types', 'services', 'service_checklist_items', 'deadline_rules', 'recurrences',
    'tasks', 'task_checklist', 'task_comments',
    'proposals', 'proposal_lines', 'bundles', 'bundle_items', 'invoices', 'credit_notes', 'payments',
    'einvoicing_engagements', 'calculations', 'calculation_lines', 'email_templates'
  ] loop
    execute format(
      'create trigger %I after insert or update or delete on public.%I for each row execute function public.audit_row_change()',
      t || '_audit', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. No hard deletes (profiles are excluded: deleting a login in Supabase Auth
--    must be able to remove its profile; normally staff are deactivated instead)
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'settings', 'public_holidays', 'tax_rules',
    'clients', 'client_identity', 'client_contacts', 'client_documents', 'communications',
    'tracker_types', 'services', 'service_checklist_items', 'deadline_rules', 'recurrences',
    'tasks', 'task_checklist', 'task_comments', 'reminders', 'notifications', 'notification_reads',
    'proposals', 'proposal_lines', 'bundles', 'bundle_items', 'invoices', 'credit_notes', 'payments',
    'einvoicing_engagements', 'calculations', 'calculation_lines', 'email_templates', 'email_outbox'
  ] loop
    execute format(
      'create trigger %I before delete on public.%I for each row execute function public.prevent_hard_delete()',
      t || '_no_delete', t);
  end loop;
end;
$$;

create trigger audit_log_read_only
  before update or delete on public.audit_log
  for each row execute function public.guard_audit_log();

-- ---------------------------------------------------------------------------
-- 4. Staff can't archive or restore
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'clients', 'client_contacts', 'client_documents', 'communications', 'recurrences',
    'tasks', 'task_checklist', 'task_comments', 'proposals', 'proposal_lines',
    'invoices', 'payments', 'einvoicing_engagements', 'calculations', 'calculation_lines'
  ] loop
    execute format(
      'create trigger %I before insert or update on public.%I for each row execute function public.guard_archive()',
      t || '_guard_archive', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Table-specific rules
-- ---------------------------------------------------------------------------
create trigger tax_rules_guard_overlap
  before insert or update on public.tax_rules
  for each row execute function public.guard_tax_rule_overlap();
create trigger tax_rules_guard_update
  before update on public.tax_rules
  for each row execute function public.guard_tax_rule_update();
create trigger tax_rules_guard_insert
  before insert on public.tax_rules
  for each row execute function public.guard_tax_rule_insert();

create trigger clients_guard_update
  before update on public.clients
  for each row execute function public.guard_client_update();

create trigger deadline_rules_guard_update
  before update on public.deadline_rules
  for each row execute function public.guard_deadline_rule_update();

create trigger tasks_guard_service_enabled
  before insert or update of service_id on public.tasks
  for each row execute function public.guard_service_enabled();
create trigger tasks_guard_stage
  before insert or update of stage, service_id on public.tasks
  for each row execute function public.guard_task_stage();
create trigger tasks_guard_write
  before insert or update on public.tasks
  for each row execute function public.guard_task_write();

create trigger recurrences_guard_service_enabled
  before insert or update of service_id on public.recurrences
  for each row execute function public.guard_service_enabled();

create trigger proposals_assign_ref
  before insert on public.proposals
  for each row execute function public.assign_proposal_ref();
create trigger proposals_guard_update
  before update on public.proposals
  for each row execute function public.guard_proposal_update();

create trigger proposal_lines_guard_service_enabled
  before insert or update of service_id on public.proposal_lines
  for each row execute function public.guard_service_enabled();
create trigger proposal_lines_guard_write
  before insert or update on public.proposal_lines
  for each row execute function public.guard_proposal_line_write();
create trigger proposal_lines_recalc_totals
  after insert or update on public.proposal_lines
  for each row execute function public.recalc_proposal_totals();

create trigger invoices_guard_write
  before insert or update on public.invoices
  for each row execute function public.guard_invoice_write();

create trigger credit_notes_guard_write
  before insert or update on public.credit_notes
  for each row execute function public.guard_credit_note_write();

create trigger payments_guard_write
  before insert or update on public.payments
  for each row execute function public.guard_payment_write();

create trigger calculations_guard_write
  before update on public.calculations
  for each row execute function public.guard_calculation_write();
create trigger calculation_lines_guard_write
  before insert or update on public.calculation_lines
  for each row execute function public.guard_calculation_line_write();

-- ---------------------------------------------------------------------------
-- 6. Row Level Security: switched on for every table
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end;
$$;

-- Configuration: every staff member can read it, only an Admin can change it.
do $$
declare
  t text;
begin
  foreach t in array array[
    'settings', 'public_holidays', 'tracker_types', 'services', 'service_checklist_items',
    'bundles', 'bundle_items', 'email_templates'
  ] loop
    execute format('create policy %I on public.%I for select to authenticated using ((select public.is_staff()))', t || '_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check ((select public.is_admin()))', t || '_insert_admin', t);
    -- USING lets staff "reach" the row so they get a clear refusal from WITH CHECK
    -- instead of a silent "0 rows changed".
    execute format('create policy %I on public.%I for update to authenticated using ((select public.is_staff())) with check ((select public.is_admin()))', t || '_update_admin', t);
  end loop;
end;
$$;

-- Tax rules and deadline rules: Admin creates/edits, Head confirms (column rules are in triggers).
do $$
declare
  t text;
begin
  foreach t in array array['tax_rules', 'deadline_rules'] loop
    execute format('create policy %I on public.%I for select to authenticated using ((select public.is_staff()))', t || '_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check ((select public.is_admin()))', t || '_insert_admin', t);
    execute format('create policy %I on public.%I for update to authenticated using ((select public.is_staff())) with check ((select public.is_head_or_admin()))', t || '_update_head_admin', t);
  end loop;
end;
$$;

-- Shared business data: every staff member can read, add and update.
-- (Archiving, reassigning, approving and issued-document rules are in triggers.)
do $$
declare
  t text;
begin
  foreach t in array array[
    'clients', 'client_contacts', 'client_documents', 'communications', 'recurrences',
    'task_checklist', 'proposals', 'proposal_lines', 'invoices', 'payments',
    'einvoicing_engagements', 'calculations', 'calculation_lines'
  ] loop
    execute format('create policy %I on public.%I for select to authenticated using ((select public.is_staff()))', t || '_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check ((select public.is_staff()))', t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using ((select public.is_staff())) with check ((select public.is_staff()))', t || '_update', t);
  end loop;
end;
$$;

-- Profiles: everyone sees the team; you edit yourself, an Admin edits anyone.
create policy profiles_select on public.profiles
  for select to authenticated using ((select public.is_staff()));
create policy profiles_insert_admin on public.profiles
  for insert to authenticated with check ((select public.is_admin()));
create policy profiles_update on public.profiles
  for update to authenticated
  using ((select public.is_staff()))
  with check ((select public.is_admin()) or id = (select auth.uid()));

-- Tasks: staff update the tasks they are assigned to, review, or created.
create policy tasks_select on public.tasks
  for select to authenticated using ((select public.is_staff()));
create policy tasks_insert on public.tasks
  for insert to authenticated with check ((select public.is_staff()));
create policy tasks_update on public.tasks
  for update to authenticated
  using ((select public.is_staff()))
  with check (
    (select public.is_head_or_admin())
    or assignee_id = (select auth.uid())
    or reviewer_id = (select auth.uid())
    or created_by = (select auth.uid())
  );

-- Comments: anyone adds, you edit only your own.
create policy task_comments_select on public.task_comments
  for select to authenticated using ((select public.is_staff()));
create policy task_comments_insert on public.task_comments
  for insert to authenticated with check ((select public.is_staff()) and user_id = (select auth.uid()));
create policy task_comments_update on public.task_comments
  for update to authenticated
  using ((select public.is_staff()))
  with check (user_id = (select auth.uid()) or (select public.is_head_or_admin()));

-- Credit notes correct an issued invoice: Head of department or Admin only.
create policy credit_notes_select on public.credit_notes
  for select to authenticated using ((select public.is_staff()));
create policy credit_notes_insert on public.credit_notes
  for insert to authenticated with check ((select public.is_head_or_admin()));

-- Notifications: you see your own and the ones for everyone.
create policy notifications_select on public.notifications
  for select to authenticated
  using ((select public.is_staff()) and (user_id is null or user_id = (select auth.uid())));
create policy notifications_insert on public.notifications
  for insert to authenticated with check ((select public.is_staff()));
create policy notifications_update_own on public.notifications
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy notification_reads_select on public.notification_reads
  for select to authenticated using (user_id = (select auth.uid()));
create policy notification_reads_insert on public.notification_reads
  for insert to authenticated with check ((select public.is_staff()) and user_id = (select auth.uid()));

-- Reminders are written by the daily job (service role); staff can read them.
create policy reminders_select on public.reminders
  for select to authenticated using ((select public.is_staff()));

-- Outbox: staff actions can queue an email; only an Admin can see the outbox.
create policy email_outbox_select on public.email_outbox
  for select to authenticated using ((select public.is_admin()));
create policy email_outbox_insert on public.email_outbox
  for insert to authenticated
  with check ((select public.is_staff()) and status in ('held', 'queued') and sent_at is null);

-- Audit log: staff can read history (it never contains full ID numbers).
create policy audit_log_select on public.audit_log
  for select to authenticated using ((select public.is_staff()));

-- Job runs: Admin can read.
create policy job_runs_select on public.job_runs
  for select to authenticated using ((select public.is_admin()));

-- client_identity, login_attempts, number_counters, demo_rows:
-- RLS on and NO policies = no direct access for any logged-in user.

-- ---------------------------------------------------------------------------
-- 7. Grants (privileges are the outer wall; RLS policies are the inner one)
-- ---------------------------------------------------------------------------
revoke all on all tables in schema public from anon, authenticated;
grant select, insert, update on all tables in schema public to authenticated;
-- nobody deletes through the API
revoke delete, truncate on all tables in schema public from authenticated;
-- read-only for logged-in users
revoke insert, update on public.audit_log, public.job_runs, public.reminders from authenticated;
revoke update on public.email_outbox, public.credit_notes, public.notification_reads from authenticated;
-- no direct access at all
revoke all on public.client_identity, public.login_attempts, public.number_counters, public.demo_rows from authenticated;
grant all on all tables in schema public to service_role;

-- Functions: nothing is callable unless granted below.
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function
  public.app_role(),
  public.is_staff(),
  public.is_admin(),
  public.is_head(),
  public.is_head_or_admin(),
  public.dubai_today(),
  public.vat_half_up(bigint, integer),
  public.update_setting(text, jsonb),
  public.create_tax_rule_version(text, text, date, text, text, text),
  public.set_client_identity(uuid, text, text),
  public.reveal_client_identity(uuid)
to authenticated;
grant execute on all functions in schema public to service_role;

-- Future tables and functions start closed; each migration grants what it needs.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

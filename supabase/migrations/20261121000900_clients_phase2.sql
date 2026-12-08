-- =============================================================================
-- Phase 2: clients. Creating or editing a client with its identity numbers and
-- contacts happens in ONE transaction. History lists for the client page.
-- Functions are SECURITY INVOKER: they run as the logged-in person, so every
-- Row Level Security rule still applies.
-- =============================================================================

create or replace function public.nullif_blank(p text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(trim(p), '')
$$;

-- Writes the client columns from a JSON object (only the keys present are used on update).
create or replace function public.create_client(
  p_client jsonb,
  p_emirates_id_no text default null,
  p_passport_no text default null,
  p_contacts jsonb default '[]'::jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid;
  c jsonb;
begin
  insert into public.clients (
    legal_name, trade_name, client_type, legal_form, trade_license_no, trade_license_expiry,
    emirates_id_expiry, passport_expiry, ct_trn, vat_trn, financial_year_end_month, financial_year_end_day,
    tax_treatment, vat_tax_period, vat_period_start_month, address, status, owner_id, parent_client_id,
    last_12m_revenue_fils, last_12m_taxable_sales_fils, notes
  ) values (
    trim(p_client ->> 'legal_name'),
    public.nullif_blank(p_client ->> 'trade_name'),
    public.nullif_blank(p_client ->> 'client_type'),
    public.nullif_blank(p_client ->> 'legal_form'),
    public.nullif_blank(p_client ->> 'trade_license_no'),
    (public.nullif_blank(p_client ->> 'trade_license_expiry'))::date,
    (public.nullif_blank(p_client ->> 'emirates_id_expiry'))::date,
    (public.nullif_blank(p_client ->> 'passport_expiry'))::date,
    public.nullif_blank(p_client ->> 'ct_trn'),
    public.nullif_blank(p_client ->> 'vat_trn'),
    (p_client ->> 'financial_year_end_month')::smallint,
    (p_client ->> 'financial_year_end_day')::smallint,
    public.nullif_blank(p_client ->> 'tax_treatment'),
    public.nullif_blank(p_client ->> 'vat_tax_period'),
    (p_client ->> 'vat_period_start_month')::smallint,
    public.nullif_blank(p_client ->> 'address'),
    coalesce(public.nullif_blank(p_client ->> 'status'), 'onboarding'),
    coalesce((public.nullif_blank(p_client ->> 'owner_id'))::uuid, auth.uid()),
    (public.nullif_blank(p_client ->> 'parent_client_id'))::uuid,
    (p_client ->> 'last_12m_revenue_fils')::bigint,
    (p_client ->> 'last_12m_taxable_sales_fils')::bigint,
    public.nullif_blank(p_client ->> 'notes')
  )
  returning id into v_id;

  if public.nullif_blank(p_emirates_id_no) is not null or public.nullif_blank(p_passport_no) is not null then
    perform public.set_client_identity(v_id, p_emirates_id_no, p_passport_no);
  end if;

  for c in select value from jsonb_array_elements(coalesce(p_contacts, '[]'::jsonb)) loop
    insert into public.client_contacts (client_id, name, role, email, phone, is_primary)
    values (v_id, trim(c ->> 'name'), public.nullif_blank(c ->> 'role'), public.nullif_blank(c ->> 'email'),
            public.nullif_blank(c ->> 'phone'), coalesce((c ->> 'is_primary')::boolean, false));
  end loop;

  return v_id;
end;
$$;

create or replace function public.update_client(
  p_id uuid,
  p_client jsonb,
  p_identity_changed boolean default false,
  p_emirates_id_no text default null,
  p_passport_no text default null
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.clients set
    legal_name = trim(p_client ->> 'legal_name'),
    trade_name = public.nullif_blank(p_client ->> 'trade_name'),
    client_type = public.nullif_blank(p_client ->> 'client_type'),
    legal_form = public.nullif_blank(p_client ->> 'legal_form'),
    trade_license_no = public.nullif_blank(p_client ->> 'trade_license_no'),
    trade_license_expiry = (public.nullif_blank(p_client ->> 'trade_license_expiry'))::date,
    emirates_id_expiry = (public.nullif_blank(p_client ->> 'emirates_id_expiry'))::date,
    passport_expiry = (public.nullif_blank(p_client ->> 'passport_expiry'))::date,
    ct_trn = public.nullif_blank(p_client ->> 'ct_trn'),
    vat_trn = public.nullif_blank(p_client ->> 'vat_trn'),
    financial_year_end_month = (p_client ->> 'financial_year_end_month')::smallint,
    financial_year_end_day = (p_client ->> 'financial_year_end_day')::smallint,
    tax_treatment = public.nullif_blank(p_client ->> 'tax_treatment'),
    vat_tax_period = public.nullif_blank(p_client ->> 'vat_tax_period'),
    vat_period_start_month = (p_client ->> 'vat_period_start_month')::smallint,
    address = public.nullif_blank(p_client ->> 'address'),
    status = coalesce(public.nullif_blank(p_client ->> 'status'), status),
    owner_id = coalesce((public.nullif_blank(p_client ->> 'owner_id'))::uuid, owner_id),
    parent_client_id = (public.nullif_blank(p_client ->> 'parent_client_id'))::uuid,
    last_12m_revenue_fils = (p_client ->> 'last_12m_revenue_fils')::bigint,
    last_12m_taxable_sales_fils = (p_client ->> 'last_12m_taxable_sales_fils')::bigint,
    notes = public.nullif_blank(p_client ->> 'notes')
  where id = p_id;
  if not found then
    raise exception 'Client not found.' using errcode = 'P0002';
  end if;
  if p_identity_changed then
    perform public.set_client_identity(p_id, p_emirates_id_no, p_passport_no);
  end if;
end;
$$;

-- Imports many clients in one transaction (Excel import). All or nothing.
create or replace function public.import_clients(p_clients jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  c jsonb;
  n integer := 0;
begin
  for c in select value from jsonb_array_elements(p_clients) loop
    perform public.create_client(c -> 'client', null, null, coalesce(c -> 'contacts', '[]'::jsonb));
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- History of a client: the client row and everything attached to it.
-- SECURITY DEFINER only to look up the identity row's id (staff can't read that
-- table); it returns audit rows, which every staff member may read anyway.
create or replace function public.client_history(p_client_id uuid)
returns setof public.audit_log
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_staff() then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  return query
    select a.* from public.audit_log a
    where (a.entity = 'clients' and a.entity_id = p_client_id)
       or a.entity_id in (
         select id from public.client_contacts where client_id = p_client_id
         union all select id from public.client_documents where client_id = p_client_id
         union all select id from public.communications where client_id = p_client_id
         union all select id from public.client_identity where client_id = p_client_id
       )
    order by a.at desc
    limit 300;
end;
$$;

-- Account mapping per client, remembered for the CT calculator (Phase 8).
create table public.client_account_mappings (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id),
  account text not null,
  category text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  unique (client_id, account)
);

create trigger client_account_mappings_set_updated_at before update on public.client_account_mappings
  for each row execute function public.set_updated_at();
create trigger client_account_mappings_audit after insert or update or delete on public.client_account_mappings
  for each row execute function public.audit_row_change();
create trigger client_account_mappings_no_delete before delete on public.client_account_mappings
  for each row execute function public.prevent_hard_delete();
alter table public.client_account_mappings enable row level security;
create policy client_account_mappings_select on public.client_account_mappings for select to authenticated using ((select public.is_staff()));
create policy client_account_mappings_insert on public.client_account_mappings for insert to authenticated with check ((select public.is_staff()));
create policy client_account_mappings_update on public.client_account_mappings for update to authenticated using ((select public.is_staff())) with check ((select public.is_staff()));
grant select, insert, update on public.client_account_mappings to authenticated;
grant all on public.client_account_mappings to service_role;

grant execute on function
  public.nullif_blank(text),
  public.create_client(jsonb, text, text, jsonb),
  public.update_client(uuid, jsonb, boolean, text, text),
  public.import_clients(jsonb),
  public.client_history(uuid)
to authenticated;

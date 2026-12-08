-- =============================================================================
-- Phase 7: every tax invoice FinApt issues is complete, and stays exactly as issued.
--
-- Section 5A ("FinApt's own tax invoices"): the invoice shows FinApt's name,
-- address and TRN, and the client's name, address and TRN (if registered); an
-- issued invoice is never edited.
--
--   * An invoice can't be issued until FinApt's address and VAT TRN are set in
--     Settings and the client's address is on the client record.
--   * The supplier and customer details are kept on the invoice (and on each
--     credit note) at the moment it is issued. A later change to Settings or to
--     the client record never changes a document that has been issued.
-- Nothing is removed: new columns only. Invoices issued before this migration get
-- the details as they are now (Settings and client record).
-- =============================================================================

alter table public.invoices
  add column supplier_name text,
  add column supplier_address text,
  add column supplier_trn text,
  add column customer_name text,
  add column customer_address text,
  add column customer_trn text;

alter table public.credit_notes
  add column supplier_name text,
  add column supplier_address text,
  add column supplier_trn text,
  add column customer_name text,
  add column customer_address text,
  add column customer_trn text;

-- A text setting, trimmed; null when not set.
create or replace function public.text_setting(p_key text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select nullif(trim(value #>> '{}'), '')
  from public.settings
  where key = p_key and jsonb_typeof(value) = 'string' and archived_at is null
$$;

-- FinApt's details for a tax document, as set in Settings today. Refuses when the
-- address or the VAT TRN isn't set: both must be on every tax invoice and credit note.
create or replace function public.finapt_tax_details(out name text, out address text, out trn text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  name := coalesce(public.text_setting('company_name'), 'FinApt Group');
  address := public.text_setting('company_address');
  trn := public.text_setting('company_trn');
  if address is null or trn is null then
    raise exception 'Enter FinApt''s address and VAT TRN in Settings → General first: both must be on every tax invoice.' using errcode = '23514';
  end if;
end;
$$;

create or replace function public.guard_invoice_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_year integer;
  v_finapt record;
  v_client public.clients;
begin
  if tg_op = 'UPDATE' and old.issued_at is not null then
    -- an issued tax invoice is read-only; only its payment and e-invoicing status move on
    if new.invoice_no is distinct from old.invoice_no
       or new.client_id is distinct from old.client_id
       or new.proposal_id is distinct from old.proposal_id
       or new.task_id is distinct from old.task_id
       or new.description is distinct from old.description
       or new.date_of_supply is distinct from old.date_of_supply
       or new.vat_rate_bp is distinct from old.vat_rate_bp
       or new.amount_fils is distinct from old.amount_fils
       or new.vat_fils is distinct from old.vat_fils
       or new.total_fils is distinct from old.total_fils
       or new.issued_at is distinct from old.issued_at
       or new.due_at is distinct from old.due_at
       or new.archived_at is distinct from old.archived_at
       or new.supplier_name is distinct from old.supplier_name
       or new.supplier_address is distinct from old.supplier_address
       or new.supplier_trn is distinct from old.supplier_trn
       or new.customer_name is distinct from old.customer_name
       or new.customer_address is distinct from old.customer_address
       or new.customer_trn is distinct from old.customer_trn
       or new.status in ('to_raise', 'no_charge') then
      raise exception 'An issued tax invoice can''t be changed. Issue a credit note instead.' using errcode = '42501';
    end if;
    return new;
  end if;

  if new.issued_at is not null then
    -- being issued now: keep the details the law needs, as they are today
    select * into v_finapt from public.finapt_tax_details();
    select * into v_client from public.clients where id = new.client_id;
    if nullif(trim(coalesce(v_client.address, '')), '') is null then
      raise exception 'Add the client''s address on the client record first: it must be on the tax invoice.' using errcode = '23514';
    end if;
    new.supplier_name := v_finapt.name;
    new.supplier_address := v_finapt.address;
    new.supplier_trn := v_finapt.trn;
    new.customer_name := v_client.legal_name;
    new.customer_address := trim(v_client.address);
    new.customer_trn := nullif(trim(coalesce(v_client.vat_trn, '')), '');
  else
    -- not issued: nothing is printed yet, so nothing is kept
    new.supplier_name := null;
    new.supplier_address := null;
    new.supplier_trn := null;
    new.customer_name := null;
    new.customer_address := null;
    new.customer_trn := null;
  end if;

  -- numbering: the next number is taken in the same transaction that issues the invoice
  if new.issued_at is not null and new.invoice_no is null then
    v_year := extract(year from new.issued_at)::integer;
    new.invoice_no := 'FA-INV-' || v_year || '-' || lpad(public.next_document_number('invoice', v_year)::text, 4, '0');
  elsif tg_op = 'INSERT' and new.issued_at is null then
    new.invoice_no := null;
  elsif tg_op = 'UPDATE' and new.invoice_no is distinct from old.invoice_no then
    raise exception 'Invoice numbers are set by the system.' using errcode = '42501';
  end if;
  return new;
end;
$$;

create or replace function public.guard_credit_note_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_invoice public.invoices;
  v_client public.clients;
  v_finapt record;
  v_credited bigint;
  v_year integer;
begin
  if tg_op = 'UPDATE' then
    raise exception 'A credit note can''t be changed once issued.' using errcode = '42501';
  end if;

  select * into v_invoice from public.invoices where id = new.invoice_id;
  if v_invoice.issued_at is null then
    raise exception 'A credit note can only be issued against an issued invoice.' using errcode = '23514';
  end if;
  if new.vat_rate_bp <> v_invoice.vat_rate_bp then
    raise exception 'A credit note uses the same VAT rate as its invoice.' using errcode = '23514';
  end if;
  select coalesce(sum(total_fils), 0) into v_credited
  from public.credit_notes where invoice_id = new.invoice_id and archived_at is null;
  if v_credited + new.total_fils > v_invoice.total_fils then
    raise exception 'Credit notes can''t add up to more than the invoice total.' using errcode = '23514';
  end if;

  -- FinApt as it is today; the client as on the invoice it corrects
  select * into v_finapt from public.finapt_tax_details();
  select * into v_client from public.clients where id = v_invoice.client_id;
  new.supplier_name := v_finapt.name;
  new.supplier_address := v_finapt.address;
  new.supplier_trn := v_finapt.trn;
  new.customer_name := coalesce(v_invoice.customer_name, v_client.legal_name);
  new.customer_address := coalesce(v_invoice.customer_address, v_client.address);
  new.customer_trn := coalesce(v_invoice.customer_trn, v_client.vat_trn);

  v_year := extract(year from new.issued_at)::integer;
  new.credit_note_no := 'FA-CN-' || v_year || '-' || lpad(public.next_document_number('credit_note', v_year)::text, 4, '0');
  return new;
end;
$$;

-- Documents issued before today: keep the details as they are now. The guards
-- refuse any change to an issued document, so they are paused for this one update.
alter table public.invoices disable trigger invoices_guard_write;
update public.invoices i
set supplier_name = coalesce(public.text_setting('company_name'), 'FinApt Group'),
    supplier_address = public.text_setting('company_address'),
    supplier_trn = public.text_setting('company_trn'),
    customer_name = c.legal_name,
    customer_address = nullif(trim(coalesce(c.address, '')), ''),
    customer_trn = nullif(trim(coalesce(c.vat_trn, '')), '')
from public.clients c
where c.id = i.client_id and i.issued_at is not null and i.customer_name is null;
alter table public.invoices enable trigger invoices_guard_write;

alter table public.credit_notes disable trigger credit_notes_guard_write;
update public.credit_notes n
set supplier_name = i.supplier_name,
    supplier_address = i.supplier_address,
    supplier_trn = i.supplier_trn,
    customer_name = i.customer_name,
    customer_address = i.customer_address,
    customer_trn = i.customer_trn
from public.invoices i
where i.id = n.invoice_id and n.customer_name is null;
alter table public.credit_notes enable trigger credit_notes_guard_write;

-- only the guards above use these (they run as the owner): nobody calls them directly
revoke all on function public.text_setting(text) from public, anon, authenticated;
revoke all on function public.finapt_tax_details() from public, anon, authenticated;

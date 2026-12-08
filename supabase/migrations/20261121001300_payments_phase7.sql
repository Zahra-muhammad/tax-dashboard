-- =============================================================================
-- Phase 7: payments. Raising a tax invoice (gapless number), payment status
-- kept in step with payments and credit notes, "No charge", hold-until-paid.
-- =============================================================================

-- Raises an invoice once "Raise invoice" has appeared (raise_from reached).
-- The number is taken in the same transaction (no gaps, no reuse).
create or replace function public.raise_invoice(p_invoice_id uuid, p_date_of_supply date default null)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_inv public.invoices;
  v_today date := public.dubai_today();
  v_days integer;
  v_no text;
begin
  select * into v_inv from public.invoices where id = p_invoice_id for update;
  if v_inv.id is null then
    raise exception 'Invoice not found.' using errcode = 'P0002';
  end if;
  if v_inv.status <> 'to_raise' then
    raise exception 'This invoice has already been raised or marked as no charge.' using errcode = '23514';
  end if;
  if v_inv.raise_from is null or v_inv.raise_from > v_today then
    raise exception 'This invoice is not due to be raised yet (it depends on the payment term).' using errcode = '23514';
  end if;
  if v_inv.amount_fils <= 0 then
    raise exception 'Use "No charge" for an invoice of AED 0.' using errcode = '23514';
  end if;
  if coalesce(p_date_of_supply, v_inv.date_of_supply, v_today) > v_today then
    raise exception 'The date of supply can''t be in the future.' using errcode = '23514';
  end if;
  select (value)::text::integer into v_days from public.settings where key = 'invoice_payment_days' and jsonb_typeof(value) = 'number';
  if v_days is null then
    raise exception 'Set "Invoice payment terms (days)" in Settings first.' using errcode = '23514';
  end if;

  update public.invoices
  set status = 'raised',
      issued_at = v_today,
      date_of_supply = coalesce(p_date_of_supply, date_of_supply, v_today),
      due_at = v_today + v_days
  where id = p_invoice_id
  returning invoice_no into v_no;
  return v_no;
end;
$$;

create or replace function public.mark_invoice_no_charge(p_invoice_id uuid, p_reason text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Give a reason, e.g. "Covered by the CSP package".' using errcode = '23514';
  end if;
  update public.invoices set status = 'no_charge', no_charge_reason = trim(p_reason)
  where id = p_invoice_id and status = 'to_raise';
  if not found then
    raise exception 'Only an invoice that hasn''t been raised can be marked as no charge.' using errcode = '23514';
  end if;
end;
$$;

-- Keeps an issued invoice's status in step with its payments and credit notes:
-- Raised -> Partly paid -> Received, or Overdue once the due date has passed.
-- When fully paid, work that was "held until paid" is released.
create or replace function public.refresh_invoice_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := coalesce(new.invoice_id, old.invoice_id);
  v_inv public.invoices;
  v_paid bigint;
  v_credited bigint;
  v_status text;
begin
  select * into v_inv from public.invoices where id = v_id;
  if v_inv.issued_at is null then
    return null;
  end if;
  select coalesce(sum(amount_fils), 0) into v_paid from public.payments where invoice_id = v_id and archived_at is null;
  select coalesce(sum(total_fils), 0) into v_credited from public.credit_notes where invoice_id = v_id and archived_at is null;
  v_status := case
    when v_paid + v_credited >= v_inv.total_fils then 'received'
    when v_inv.due_at < public.dubai_today() then 'overdue'
    when v_paid > 0 then 'partly_paid'
    else 'raised'
  end;
  if v_status is distinct from v_inv.status then
    update public.invoices set status = v_status where id = v_id;
  end if;
  if v_status = 'received' and v_inv.proposal_id is not null then
    update public.tasks set hold_until_paid = false
    where hold_until_paid and proposal_line_id in (select id from public.proposal_lines where proposal_id = v_inv.proposal_id);
  end if;
  return null;
end;
$$;

create trigger payments_refresh_invoice after insert or update on public.payments
  for each row execute function public.refresh_invoice_status();
create trigger credit_notes_refresh_invoice after insert on public.credit_notes
  for each row execute function public.refresh_invoice_status();

grant execute on function
  public.raise_invoice(uuid, date),
  public.mark_invoice_no_charge(uuid, text)
to authenticated;

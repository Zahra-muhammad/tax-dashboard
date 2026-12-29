-- =============================================================================
-- The approved proposal design (29 Dec 2026): the CT filing proposal as a PDF and
-- a PowerPoint file (proposal-template/DESIGN.md). Its wording is fixed and lives
-- in code (lib/proposals/document/wording.ts); only these values change per client.
--
--   letter_ref          "FinApt/Tax/2612/0082": the letter's own reference. The
--                       proposal number (ref_no, FA-TAX-…) stays as it is.
--   letter_date         the date on the letter ("Dec 24, 2026"); the cover month
--                       ("December 2026") is worked out from it
--   licence_authority   "Dubai Development Authority"
--   licence_no          the trade licence number, filled in from the client
--   business_activities "Software Consultancy, Customer Service, …"
--   tax_year            2026 ("tax year 2026", "TY 2026")
--   payment_terms_text  "100% advance"
--   timeline            the timeline days ("8 - 10"), the 3 column headings and
--                       the 3 rows of the Gantt chart (activity, which columns)
--   signatory_name/_title  who signs the letter; the default is in Settings
--
-- All optional: older proposals keep working. Fee lines, VAT and the total are the
-- proposal's own lines and totals (proposal_lines), unchanged.
-- =============================================================================

alter table public.proposals
  add column letter_ref text check (letter_ref is null or length(trim(letter_ref)) between 1 and 60),
  add column letter_date date,
  add column licence_authority text check (licence_authority is null or length(trim(licence_authority)) between 1 and 200),
  add column licence_no text check (licence_no is null or length(trim(licence_no)) between 1 and 100),
  add column business_activities text check (business_activities is null or length(trim(business_activities)) between 1 and 1000),
  -- Corporate Tax started on 1 June 2023, so no earlier tax year
  add column tax_year smallint check (tax_year between 2023 and 2100),
  add column payment_terms_text text check (payment_terms_text is null or length(trim(payment_terms_text)) between 1 and 100),
  add column timeline jsonb check (
    timeline is null or (
      jsonb_typeof(timeline) = 'object'
      and jsonb_typeof(timeline -> 'days') = 'string'
      and jsonb_typeof(timeline -> 'columns') = 'array' and jsonb_array_length(timeline -> 'columns') = 3
      and jsonb_typeof(timeline -> 'rows') = 'array' and jsonb_array_length(timeline -> 'rows') = 3
      and not jsonb_path_exists(timeline, '$.columns[*] ? (@.type() != "string")')
      -- each row: a name, the column it starts in (0, 1 or 2) and how many columns it covers
      and not jsonb_path_exists(timeline, '$.rows[*] ? (@.label.type() != "string" || @.start.type() != "number" || @.span.type() != "number")')
      and not jsonb_path_exists(timeline, '$.rows[*] ? (@.start < 0 || @.start > 2 || @.span < 1 || @.start + @.span > 3 || @.start != @.start.floor() || @.span != @.span.floor())')
    )
  ),
  add column signatory_name text check (signatory_name is null or length(trim(signatory_name)) between 1 and 120),
  add column signatory_title text check (signatory_title is null or length(trim(signatory_title)) between 1 and 120);

-- Once a proposal has been sent, what the client received never changes. Sending
-- saves these values in the same update (old status draft), so that is allowed.
create or replace function public.guard_proposal_document()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status not in ('draft', 'pending_approval') and (
       new.letter_ref is distinct from old.letter_ref
    or new.letter_date is distinct from old.letter_date
    or new.licence_authority is distinct from old.licence_authority
    or new.licence_no is distinct from old.licence_no
    or new.business_activities is distinct from old.business_activities
    or new.tax_year is distinct from old.tax_year
    or new.payment_terms_text is distinct from old.payment_terms_text
    or new.timeline is distinct from old.timeline
    or new.signatory_name is distinct from old.signatory_name
    or new.signatory_title is distinct from old.signatory_title
  ) then
    raise exception 'A proposal''s document details can''t change after it has been sent.' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.guard_proposal_document() from public, anon, authenticated;

create trigger proposals_guard_document
  before update on public.proposals
  for each row execute function public.guard_proposal_document();

-- "Renew": next year's draft from last year's proposal. Now also carries the
-- document details: the same licence, activities, terms, timeline and signatory,
-- the next tax year, and a new letter date and reference (worked out again).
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
  insert into public.proposals (
    client_id, payment_term, retainer_frequency, valid_until, vat_rate_bp, body_overrides, renewed_from_id, notes,
    licence_authority, licence_no, business_activities, tax_year, payment_terms_text, timeline, signatory_name, signatory_title
  )
  values (
    v_p.client_id, v_p.payment_term, v_p.retainer_frequency, p_valid_until, v_p.vat_rate_bp, v_p.body_overrides, v_p.id, v_p.notes,
    v_p.licence_authority, v_p.licence_no, v_p.business_activities,
    case when v_p.tax_year is null or v_p.tax_year >= 2100 then v_p.tax_year else v_p.tax_year + 1 end,
    v_p.payment_terms_text, v_p.timeline, v_p.signatory_name, v_p.signatory_title
  )
  returning id into v_new;
  insert into public.proposal_lines (proposal_id, service_id, description, quantity, unit_fee_fils, line_total_fils, sort_order)
  select v_new, l.service_id, l.description, l.quantity, l.unit_fee_fils, l.line_total_fils, l.sort_order
  from public.proposal_lines l join public.services s on s.id = l.service_id
  where l.proposal_id = p_proposal_id and l.archived_at is null and s.enabled;
  return v_new;
end;
$$;

-- Who signs the proposal letter by default. Empty until the Admin enters it
-- (Settings → General); each proposal can change it.
insert into public.settings (key, value, label, description, category) values
  ('proposal_signatory_name', 'null', 'Proposal signatory (name)', 'Signs the letter in the CT filing proposal. Each proposal can change it.', 'proposals'),
  ('proposal_signatory_title', 'null', 'Proposal signatory (title)', 'Printed under the signatory''s name, e.g. their role at FinApt.', 'proposals');

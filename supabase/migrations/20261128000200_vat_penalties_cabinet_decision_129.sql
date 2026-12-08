-- =============================================================================
-- VAT penalties: Cabinet Decision No. 129 of 2025 from 14 April 2026. The user's
-- decisions of 28 Nov 2026. Nothing here is confirmed by the tax team; nothing is deleted.
--
-- 1. The VAT late registration penalty from 14 Apr 2026 (AED 10,000) now cites
--    Cabinet Decision No. 129 of 2025. (Only its reference changes, which is allowed.)
-- 2. The two VAT late deregistration penalties (AED 1,000 for each month late, capped
--    at AED 10,000) started on 1 Jan 2026 and cited the VAT law. A rule's dates can't be
--    edited (guard_tax_rule_update), so each 1 Jan 2026 row is ARCHIVED (kept) and replaced by:
--      the same figure from 14 Apr 2026, citing Cabinet Decision No. 129 of 2025, and
--      the same figure from 28 Jun 2021 to 13 Apr 2026, citing Cabinet Decision No. 49
--      of 2021 (amending Cabinet Decision No. 40 of 2017), marked "check reference".
--    The earlier version starts on 28 Jun 2021, the day Cabinet Decision No. 49 of 2021
--    came into force. Nothing is added before that date: no figure was given for it.
-- =============================================================================

update public.tax_rules
   set legal_reference = 'Cabinet Decision No. 129 of 2025'
 where key = 'vat.penalty.late_registration' and effective_from = '2026-04-14' and archived_at is null;

update public.tax_rules
   set archived_at = now()
 where key in ('vat.penalty.late_deregistration_per_month', 'vat.penalty.late_deregistration_cap')
   and effective_from = '2026-01-01' and archived_at is null;

-- from 14 Apr 2026: the same figure, name and wording, citing Cabinet Decision No. 129 of 2025
insert into public.tax_rules (key, category, name, value, unit, explanation, legal_reference, source_url, effective_from, effective_to, reference_status)
select key, category, name, value, unit, explanation, 'Cabinet Decision No. 129 of 2025', source_url, date '2026-04-14', null, 'stated'
  from public.tax_rules
 where key in ('vat.penalty.late_deregistration_per_month', 'vat.penalty.late_deregistration_cap')
   and effective_from = '2026-01-01' and archived_at is not null;

-- 28 Jun 2021 to 13 Apr 2026: the same figure, citing Cabinet Decision No. 49 of 2021, to be checked
insert into public.tax_rules (key, category, name, value, unit, explanation, legal_reference, source_url, effective_from, effective_to, reference_status)
select key, category, name, value, unit, explanation, 'Cabinet Decision No. 49 of 2021 (amending Cabinet Decision No. 40 of 2017)', source_url, date '2021-06-28', date '2026-04-13', 'check_reference'
  from public.tax_rules
 where key in ('vat.penalty.late_deregistration_per_month', 'vat.penalty.late_deregistration_cap')
   and effective_from = '2026-01-01' and archived_at is not null;

-- every change above must have landed exactly once, or the whole migration is undone
do $$
declare
  n integer;
begin
  select count(*) into n from public.tax_rules
   where key in ('vat.penalty.late_registration', 'vat.penalty.late_deregistration_per_month', 'vat.penalty.late_deregistration_cap')
     and effective_from = '2026-04-14' and effective_to is null and archived_at is null
     and legal_reference = 'Cabinet Decision No. 129 of 2025' and reference_status = 'stated';
  if n <> 3 then raise exception 'expected 3 VAT penalties citing Cabinet Decision No. 129 of 2025 from 14 Apr 2026, found %', n; end if;

  select count(*) into n from public.tax_rules
   where key in ('vat.penalty.late_deregistration_per_month', 'vat.penalty.late_deregistration_cap')
     and effective_from = '2021-06-28' and effective_to = '2026-04-13' and archived_at is null and reference_status = 'check_reference';
  if n <> 2 then raise exception 'expected 2 earlier VAT late deregistration versions, found %', n; end if;

  select count(*) into n from public.tax_rules
   where key in ('vat.penalty.late_registration', 'vat.penalty.late_deregistration_per_month', 'vat.penalty.late_deregistration_cap')
     and effective_from = '2026-01-01' and archived_at is not null;
  if n <> 3 then raise exception 'the 3 VAT penalty rows from 1 Jan 2026 should be kept, archived (found %)', n; end if;
end;
$$;

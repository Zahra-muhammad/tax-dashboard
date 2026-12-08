-- =============================================================================
-- Earlier VAT rule versions and named legal references. The user's decisions of
-- 28 Nov 2026, so the tax team's review file is right. Nothing here is confirmed
-- by the tax team; nothing is deleted.
--
-- 1. VAT rules that already applied before 2026 now have an earlier version from
--    1 January 2018 (when VAT started) to 31 December 2025, the day before the
--    existing version (Federal Decree-Law No. 8 of 2017). Same figures as today:
--    the AED 375,000 mandatory threshold, the 12-month look-back, the 30-day
--    look-ahead, 30 days to apply, the AED 187,500 voluntary threshold, the 28-day
--    return deadline, 20 business days to deregister, and the 14-day tax invoice.
--    NOT given an earlier version: the 5-year limit on excess input tax and the
--    reverse-charge self-invoicing change (both new from 2026), and every other
--    VAT figure (nothing is guessed).
--
-- 2. VAT late registration penalty before 14 April 2026, both "check reference":
--      AED 20,000  1 Jan 2018 to 27 Jun 2021  (Cabinet Decision No. 40 of 2017)
--      AED 10,000  28 Jun 2021 to 13 Apr 2026 (Cabinet Decision No. 49 of 2021)
--    The figures come from EY and PwC tax alerts on Cabinet Decision No. 49 of 2021
--    (checked against those alerts on 28 Nov 2026, not against the decision's own
--    text); the user chose to use them. The tax team confirms them. The existing AED 10,000 version started on 1 Jan 2026,
--    which would overlap. A rule's dates can never be edited (guard_tax_rule_update),
--    so that row is ARCHIVED (kept, not deleted) and the same figure, name, wording
--    and reference are added again from 14 April 2026.
--
-- 3. References, each "check reference" for the tax team:
--      audit threshold (AED 50,000,000)  -> Ministerial Decision No. 82 of 2023
--                                           (was "No. 84 of 2025", which looked wrong)
--      CT late registration penalty      -> Cabinet Decision No. 10 of 2024
--      all 8 Pillar Two rules            -> Federal Decree-Law No. 60 of 2023;
--                                           Cabinet Decision No. 142 of 2024
--                                           (the 3 rows that cite FTA Decision No. 12
--                                           of 2026 keep it, at the end)
-- =============================================================================

-- 1. earlier VAT versions ---------------------------------------------------------
insert into public.tax_rules (key, category, name, value, unit, explanation, legal_reference, source_url, effective_from, effective_to, reference_status) values
  ('vat.registration.mandatory_threshold', 'VAT', 'VAT mandatory registration threshold', '37500000', 'fils',
   'Must register if taxable supplies and imports are MORE than AED 375,000 in the past 12 months, or are expected to be in the next 30 days.',
   'Federal Decree-Law No. 8 of 2017', 'https://tax.gov.ae/en/legislation.aspx', '2018-01-01', '2025-12-31', 'stated'),
  ('vat.registration.lookback_months', 'VAT', 'VAT mandatory registration: look-back period', '12', 'months',
   'Taxable supplies and imports in the past 12 months.',
   'Federal Decree-Law No. 8 of 2017', 'https://tax.gov.ae/en/legislation.aspx', '2018-01-01', '2025-12-31', 'stated'),
  ('vat.registration.lookahead_days', 'VAT', 'VAT mandatory registration: look-ahead period', '30', 'days',
   '... or expected in the next 30 days.',
   'Federal Decree-Law No. 8 of 2017', 'https://tax.gov.ae/en/legislation.aspx', '2018-01-01', '2025-12-31', 'stated'),
  ('vat.registration.days_to_apply', 'VAT', 'VAT mandatory registration: apply within', '30', 'days',
   'Apply within 30 days of passing the threshold.',
   'Federal Decree-Law No. 8 of 2017', 'https://tax.gov.ae/en/legislation.aspx', '2018-01-01', '2025-12-31', 'stated'),
  ('vat.registration.voluntary_threshold', 'VAT', 'VAT voluntary registration threshold', '18750000', 'fils',
   'May register voluntarily above AED 187,500 of supplies or expenses.',
   'Federal Decree-Law No. 8 of 2017', 'https://tax.gov.ae/en/legislation.aspx', '2018-01-01', '2025-12-31', 'stated'),
  ('vat.return.days_after_period_end', 'VAT', 'VAT return and payment deadline', '28', 'days',
   'By the 28th day after the end of the tax period.',
   'Federal Decree-Law No. 8 of 2017', 'https://tax.gov.ae/en/legislation.aspx', '2018-01-01', '2025-12-31', 'stated'),
  ('vat.deregistration.business_days_after_event', 'VAT', 'VAT deregistration: apply within', '20', 'business_days',
   'Apply within 20 business days of the event (e.g. stopping taxable supplies, falling below the threshold).',
   'Federal Decree-Law No. 8 of 2017', 'https://tax.gov.ae/en/legislation.aspx', '2018-01-01', '2025-12-31', 'stated'),
  ('vat.tax_invoice.days_after_supply', 'VAT', 'Tax invoice must be issued within', '14', 'days',
   'Within 14 days of the date of supply.',
   'Federal Decree-Law No. 8 of 2017', 'https://tax.gov.ae/en/legislation.aspx', '2018-01-01', '2025-12-31', 'stated');

-- 2. VAT late registration penalty ------------------------------------------------
-- keep the 1 Jan 2026 row (archived), and add the same figure again from 14 Apr 2026
update public.tax_rules
   set archived_at = now()
 where key = 'vat.penalty.late_registration' and effective_from = '2026-01-01' and archived_at is null;

insert into public.tax_rules (key, category, name, value, unit, explanation, legal_reference, source_url, effective_from, effective_to, reference_status)
select key, category, name, value, unit, explanation, legal_reference, source_url, date '2026-04-14', null, reference_status
  from public.tax_rules
 where key = 'vat.penalty.late_registration' and effective_from = '2026-01-01' and archived_at is not null;

insert into public.tax_rules (key, category, name, value, unit, explanation, legal_reference, source_url, effective_from, effective_to, reference_status) values
  ('vat.penalty.late_registration', 'VAT', 'VAT late registration penalty', '2000000', 'fils',
   'AED 20,000. From 28 June 2021 it is AED 10,000.',
   'Cabinet Decision No. 40 of 2017', 'https://tax.gov.ae/en/legislation.aspx', '2018-01-01', '2021-06-27', 'check_reference'),
  ('vat.penalty.late_registration', 'VAT', 'VAT late registration penalty', '1000000', 'fils',
   'AED 10,000.',
   'Cabinet Decision No. 49 of 2021 (amending Cabinet Decision No. 40 of 2017)', 'https://tax.gov.ae/en/legislation.aspx', '2021-06-28', '2026-04-13', 'check_reference');

-- 3. named references, for the tax team to check ------------------------------------
update public.tax_rules
   set legal_reference = 'Ministerial Decision No. 82 of 2023', reference_status = 'check_reference'
 where key = 'ct.audit.revenue_threshold' and archived_at is null;

update public.tax_rules
   set legal_reference = 'Cabinet Decision No. 10 of 2024', reference_status = 'check_reference'
 where key = 'ct.penalty.late_registration' and archived_at is null;

update public.tax_rules
   set legal_reference = 'Federal Decree-Law No. 60 of 2023; Cabinet Decision No. 142 of 2024'
         || case when legal_reference like '%FTA Decision No. 12 of 2026%' then '; FTA Decision No. 12 of 2026' else '' end,
       reference_status = 'check_reference'
 where category = 'P2' and archived_at is null;

-- every change above must have landed exactly once, or the whole migration is undone
do $$
declare
  n integer;
begin
  select count(*) into n from public.tax_rules
   where effective_from = '2018-01-01' and effective_to = '2025-12-31' and legal_reference = 'Federal Decree-Law No. 8 of 2017' and archived_at is null;
  if n <> 8 then raise exception 'expected 8 earlier VAT versions, found %', n; end if;

  select count(*) into n from public.tax_rules where key = 'vat.penalty.late_registration' and archived_at is null;
  if n <> 3 then raise exception 'expected 3 versions of the VAT late registration penalty in use, found %', n; end if;

  select count(*) into n from public.tax_rules where key = 'vat.penalty.late_registration' and effective_from = '2026-01-01' and archived_at is not null;
  if n <> 1 then raise exception 'the VAT late registration penalty from 1 Jan 2026 should be kept, archived'; end if;

  select count(*) into n from public.tax_rules
   where category = 'P2' and archived_at is null and reference_status = 'check_reference'
     and legal_reference like 'Federal Decree-Law No. 60 of 2023; Cabinet Decision No. 142 of 2024%';
  if n <> 8 then raise exception 'expected 8 Pillar Two rules with the new reference, found %', n; end if;
end;
$$;

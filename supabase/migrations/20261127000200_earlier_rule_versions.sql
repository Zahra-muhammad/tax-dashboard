-- =============================================================================
-- Earlier versions of two rules, so a calculation for FY 2025 (and earlier) uses a
-- rule from the table instead of the calculator's built-in value. The user's
-- decisions of 27 Nov 2026. Both are NOT confirmed by the tax team.
--
-- 1. VAT standard rate: 5% has applied since VAT started on 1 January 2018
--    (Federal Decree-Law No. 8 of 2017, Art. 3). A rule's dates can't be edited
--    (guard_tax_rule_update), so this is a new version that ends the day before the
--    existing version (from 1 January 2026).
-- 2. Late payment of Corporate Tax before 14 April 2026: 14% a year on the unpaid tax
--    (Cabinet Decision No. 75 of 2023), from 1 June 2023 to 13 April 2026. From
--    14 April 2026 the section 5A rule (pen.late_payment.annual_rate, Cabinet
--    Decision No. 129 of 2025) covers all taxes. It is its own key because the older
--    rule was for Corporate Tax only.
--
-- NOT added: the earlier VAT late-payment penalty. Its figures are not in the code or
-- the docs, so nothing is guessed; the calculator keeps its built-in value and says so.
-- =============================================================================

insert into public.tax_rules (key, category, name, value, unit, explanation, legal_reference, source_url, effective_from, effective_to, reference_status) values
  ('vat.rate.standard', 'VAT', 'VAT standard rate', '500', 'basis_points',
   '5%, since VAT started on 1 January 2018.',
   'Federal Decree-Law No. 8 of 2017, Art. 3', 'https://tax.gov.ae/en/legislation.aspx', '2018-01-01', '2025-12-31', 'stated'),
  ('ct.penalty.late_payment.annual_rate', 'PENALTIES', 'Late payment of Corporate Tax (older rule): rate per year', '1400', 'basis_points',
   '14% a year on the unpaid tax, for each month or part of a month late. From 14 April 2026: pen.late_payment.annual_rate.',
   'Cabinet Decision No. 75 of 2023', 'https://tax.gov.ae/en/legislation.aspx', '2023-06-01', '2026-04-13', 'stated');

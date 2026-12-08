-- =============================================================================
-- Reference data: trackers, services, deadline rules, tax rules (section 5A),
-- operational settings, and the document checklists from
-- docs/Tax_Services_Details.docx (generated, not typed by hand).
--
-- Every tax rule starts with confirmed_by_tax_team = false. The app shows
-- "Not yet confirmed by the tax team" until the Head of department confirms it.
-- Article numbers are not filled in: the tax team adds them when confirming.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Tracker types
-- -----------------------------------------------------------------------------
insert into public.tracker_types (code, name, stages, expected_days, warn_day, escalate_day, follow_up_every_days, follow_up_stage, expected_time_note) values
  ('registration',    'Registration',    array['Docs', 'Received', 'Submitted', 'FTA query', 'Approved'], 28, null, null, null, null, 'About 4 weeks'),
  ('deregistration',  'Deregistration',  array['Docs', 'Final return', 'Submitted', 'With FTA', 'Approved'], 120, null, null, 14, 'With FTA', 'About 4 months. Follow up every 14 days while With FTA.'),
  ('return',          'Return',          array['Data', 'Received', 'Prepared', 'Reviewed', 'Client OK', 'Filed'], null, null, null, null, null, 'CT: start 4 months before the deadline. VAT: start on day 1 (the day after the period ends).'),
  ('compliance',      'Compliance',      array['Change noted', 'Docs received', 'Updated on EmaraTax', 'FTA review', 'Approved'], 21, null, null, null, null, 'About 3 weeks'),
  ('tp_benchmarking', 'TP Benchmarking', array['Requested', 'Data received', 'In progress', 'Delivered'], 7, 5, 7, null, null, '7 days (India team). Warn on day 5, escalate on day 7.'),
  ('einvoicing',      'E-invoicing',     array['Client referred', 'Provider engaged', 'Payment due', 'Payment received'], null, null, null, null, null, 'Set per provider agreement'),
  ('advisory',        'Advisory',        array['Question', 'Researching', 'Advice sent', 'Closed'], null, null, null, null, null, 'Set per service (FinApt''s promised turnaround)');

-- -----------------------------------------------------------------------------
-- Services. Names are the full names from Tax_Services_Details.docx.
-- Default fees, scope, assumptions and exclusions are set by an Admin in
-- Settings (they were not in the documents, so they are left empty here).
-- Pillar Two is seeded switched off ("On hold").
-- -----------------------------------------------------------------------------
insert into public.services (code, tax, name, short_name, tracker_type_id, is_recurring, recurrence_frequency, start_months_before_deadline, enabled, on_hold_reason, scope_text, sort_order)
select v.code, v.tax, v.name, v.short_name, t.id, v.is_recurring, v.recurrence_frequency, v.start_months, v.enabled, v.on_hold_reason, v.scope_text, v.sort_order
from (values
  ('CT-1.1',  'CT',  'Corporate Tax Registration',                        'CT Registration',                        'registration',    false, null,             null, true,  null, null, 11),
  ('CT-1.2',  'CT',  'Corporate Tax Deregistration',                      'CT Deregistration',                      'deregistration',  false, null,             null, true,  null, null, 12),
  ('CT-1.3',  'CT',  'Corporate Tax Amendment',                           'CT Amendment',                           'compliance',      false, null,             null, true,  null, null, 13),
  ('CT-1.4',  'CT',  'Corporate Tax Return Preparation & Filing',         'CT Return Preparation & Filing',         'return',          true,  'yearly',         4,    true,  null, null, 14),
  ('CT-1.5',  'CT',  'Corporate Tax Reconsideration / Complaint',         'CT Reconsideration / Complaint',         'compliance',      false, null,             null, true,  null, null, 15),
  ('CT-1.6',  'CT',  'Corporate Tax Penalty Waiver / Instalment Request', 'CT Penalty Waiver / Instalment Request', 'compliance',      false, null,             null, true,  null, null, 16),
  ('CT-1.7',  'CT',  'Corporate Tax Advisory & Consultation',             'CT Advisory & Consultation',             'advisory',        false, null,             null, true,  null, null, 17),
  ('VAT-2.1', 'VAT', 'VAT Registration',                                  'VAT Registration',                       'registration',    false, null,             null, true,  null, null, 21),
  ('VAT-2.2', 'VAT', 'VAT Deregistration',                                'VAT Deregistration',                     'deregistration',  false, null,             null, true,  null, null, 22),
  ('VAT-2.3', 'VAT', 'VAT Registration Amendment',                        'VAT Registration Amendment',             'compliance',      false, null,             null, true,  null, null, 23),
  ('VAT-2.4', 'VAT', 'VAT Return Preparation & Filing',                   'VAT Return Preparation & Filing',        'return',          true,  'per_vat_period', 0,    true,  null, null, 24),
  ('VAT-2.5', 'VAT', 'VAT Refund Claim',                                  'VAT Refund Claim',                       'compliance',      false, null,             null, true,  null, null, 25),
  ('VAT-2.6', 'VAT', 'VAT Health Check / Compliance Review',              'VAT Health Check',                       'advisory',        false, null,             null, true,  null, null, 26),
  ('VAT-2.7', 'VAT', 'VAT Reconsideration / Complaint',                   'VAT Reconsideration / Complaint',        'compliance',      false, null,             null, true,  null, null, 27),
  ('VAT-2.8', 'VAT', 'VAT Penalty Waiver / Instalment Request',           'VAT Penalty Waiver / Instalment Request','compliance',      false, null,             null, true,  null, null, 28),
  ('VAT-2.9', 'VAT', 'VAT Advisory & Consultation',                       'VAT Advisory & Consultation',            'advisory',        false, null,             null, true,  null, null, 29),
  ('TP-3.1',  'TP',  'TP Benchmarking',                                   'TP Benchmarking',                        'tp_benchmarking', false, null,             null, true,  null, null, 31),
  ('TP-3.2',  'TP',  'TP Advisory & Consultation',                        'TP Advisory & Consultation',             'advisory',        false, null,             null, true,  null, null, 32),
  ('P2-4.1',  'P2',  'Pillar Two Applicability Assessment',               'Applicability Assessment',               'advisory',        false, null,             null, false, 'Pillar Two is under review', null, 41),
  ('P2-4.2',  'P2',  'UAE DMTT Impact Assessment',                        'UAE DMTT Impact Assessment',             'advisory',        false, null,             null, false, 'Pillar Two is under review', null, 42),
  ('P2-4.3',  'P2',  'UAE DMTT Registration / Deregistration',            'DMTT Registration / Deregistration',     'registration',    false, null,             null, false, 'Pillar Two is under review', null, 43),
  ('P2-4.4',  'P2',  'DMTT Computation & Compliance Filing',              'DMTT Computation & Compliance Filing',   'return',          false, null,             null, false, 'Pillar Two is under review',
     'DMTT computation, preparation and filing of the UAE DMTT Return, and assistance with the Pillar Two Information Return or relevant foreign-filing notification, as applicable.', 44),
  ('P2-4.5',  'P2',  'DMTT Health Check / Compliance Review',             'DMTT Health Check',                      'advisory',        false, null,             null, false, 'Pillar Two is under review', null, 45),
  ('P2-4.6',  'P2',  'DMTT Advisory & Consultation',                      'DMTT Advisory',                          'advisory',        false, null,             null, false, 'Pillar Two is under review', null, 46),
  ('EINV-1',  'EINV','E-invoicing (third-party provider)',                'E-invoicing',                            'einvoicing',      false, null,             null, true,  null,
     'FinApt refers the client to a third-party e-invoicing provider. FinApt does not run e-invoicing for the client; it tracks the fee the provider owes FinApt.', 51)
) as v(code, tax, name, short_name, tracker, is_recurring, recurrence_frequency, start_months, enabled, on_hold_reason, scope_text, sort_order)
join public.tracker_types t on t.code = v.tracker;

-- -----------------------------------------------------------------------------
-- Tax rules (section 5A of the build brief, checked by FinApt in Nov 2026).
-- Values: money in fils, rates in basis points (900 = 9%).
-- -----------------------------------------------------------------------------
insert into public.tax_rules (key, category, name, value, unit, explanation, legal_reference, source_url, effective_from) values
-- Corporate Tax (Federal Decree-Law No. 47 of 2022 and its decisions)
  ('ct.rate.zero_band_limit', 'CT', 'CT 0% band: taxable income up to', '37500000', 'fils', 'Taxable income up to AED 375,000 is taxed at 0%.', 'Federal Decree-Law No. 47 of 2022 (Corporate Tax)', 'https://tax.gov.ae/en/legislation.aspx', '2023-06-01'),
  ('ct.rate.zero_band', 'CT', 'CT rate on income up to the 0% band limit', '0', 'basis_points', '0% on taxable income up to AED 375,000.', 'Federal Decree-Law No. 47 of 2022 (Corporate Tax)', 'https://tax.gov.ae/en/legislation.aspx', '2023-06-01'),
  ('ct.rate.standard', 'CT', 'CT rate above the 0% band limit', '900', 'basis_points', '9% on the part of taxable income above AED 375,000.', 'Federal Decree-Law No. 47 of 2022 (Corporate Tax)', 'https://tax.gov.ae/en/legislation.aspx', '2023-06-01'),
  ('ct.registration.resident_company.months_after_incorporation', 'CT', 'CT registration: resident or free zone company incorporated on or after 1 March 2024', '3', 'months', 'Apply within 3 months of incorporation.', 'Federal Decree-Law No. 47 of 2022; FTA Decision No. 3 of 2024', 'https://tax.gov.ae/en/legislation.aspx', '2024-03-01'),
  ('ct.registration.foreign_company_managed_in_uae.months_after_year_end', 'CT', 'CT registration: foreign company managed and controlled in the UAE', '3', 'months', 'Apply within 3 months of the end of its financial year.', 'Federal Decree-Law No. 47 of 2022; FTA Decision No. 3 of 2024', 'https://tax.gov.ae/en/legislation.aspx', '2024-03-01'),
  ('ct.registration.natural_person.turnover_threshold', 'CT', 'CT registration: resident natural person with business turnover above', '100000000', 'fils', 'Must register if business turnover is more than AED 1,000,000 in a calendar year.', 'Federal Decree-Law No. 47 of 2022; FTA Decision No. 3 of 2024', 'https://tax.gov.ae/en/legislation.aspx', '2024-03-01'),
  ('ct.registration.natural_person.deadline', 'CT', 'CT registration deadline for a resident natural person', '03-31', 'month_day', 'By 31 March of the year after the calendar year the turnover was passed.', 'Federal Decree-Law No. 47 of 2022; FTA Decision No. 3 of 2024', 'https://tax.gov.ae/en/legislation.aspx', '2024-03-01'),
  ('ct.registration.non_resident_pe.months', 'CT', 'CT registration: non-resident with a permanent establishment', '6', 'months', 'Apply within 6 months of the permanent establishment existing.', 'Federal Decree-Law No. 47 of 2022; FTA Decision No. 3 of 2024', 'https://tax.gov.ae/en/legislation.aspx', '2024-03-01'),
  ('ct.registration.non_resident_nexus.months', 'CT', 'CT registration: non-resident with nexus (UAE immovable property income)', '3', 'months', 'Apply within 3 months.', 'Federal Decree-Law No. 47 of 2022; FTA Decision No. 3 of 2024', 'https://tax.gov.ae/en/legislation.aspx', '2024-03-01'),
  ('ct.penalty.late_registration', 'CT', 'CT late registration penalty', '1000000', 'fils', 'AED 10,000.', 'Federal Decree-Law No. 47 of 2022 and its decisions', 'https://tax.gov.ae/en/legislation.aspx', '2024-03-01'),
  ('ct.return.months_after_period_end', 'CT', 'CT return and payment deadline', '9', 'months', 'Within 9 months of the end of the tax period. The tax is paid by the same date.', 'Federal Decree-Law No. 47 of 2022 (Corporate Tax)', 'https://tax.gov.ae/en/legislation.aspx', '2023-06-01'),
  ('ct.deregistration.months_after_cessation', 'CT', 'CT deregistration deadline', '3', 'months', 'Apply within 3 months of cessation.', 'Federal Decree-Law No. 47 of 2022 (Corporate Tax)', 'https://tax.gov.ae/en/legislation.aspx', '2023-06-01'),
  ('ct.sbr.revenue_limit', 'CT', 'Small Business Relief: revenue limit', '300000000', 'fils', 'Revenue must be AED 3,000,000 or less in the tax period AND in every earlier tax period. It is an election.', 'Federal Decree-Law No. 47 of 2022; Ministerial Decision No. 73 of 2023 as amended by Ministerial Decision No. 131 (Aug 2026)', 'https://tax.gov.ae/en/legislation.aspx', '2023-06-01'),
  ('ct.sbr.period_start_on_or_after', 'CT', 'Small Business Relief: tax periods starting on or after', '2023-06-01', 'date', 'SBR is available for tax periods starting on or after 1 June 2023.', 'Ministerial Decision No. 73 of 2023 as amended by Ministerial Decision No. 131 (Aug 2026)', 'https://tax.gov.ae/en/legislation.aspx', '2023-06-01'),
  ('ct.sbr.period_end_on_or_before', 'CT', 'Small Business Relief: tax periods ending on or before', '2029-12-31', 'date', 'SBR is available only for tax periods ending on or before 31 December 2029.', 'Ministerial Decision No. 73 of 2023 as amended by Ministerial Decision No. 131 (Aug 2026)', 'https://tax.gov.ae/en/legislation.aspx', '2023-06-01'),
  ('ct.sbr.mne_group_revenue_limit', 'CT', 'Small Business Relief: not for MNE group members with consolidated revenue of at least', '315000000000', 'fils', 'Not available to members of multinational groups with consolidated revenue of AED 3.15 billion or more. Also never available to Qualifying Free Zone Persons.', 'Ministerial Decision No. 73 of 2023 as amended', 'https://tax.gov.ae/en/legislation.aspx', '2023-06-01'),
  ('ct.deduction.entertainment_share', 'CT', 'Entertainment expenses: deductible share', '5000', 'basis_points', 'Only 50% is deductible; the other 50% is added back.', 'Federal Decree-Law No. 47 of 2022 (Corporate Tax)', 'https://tax.gov.ae/en/legislation.aspx', '2023-06-01'),
  ('ct.deduction.fines_and_penalties', 'CT', 'Fines and penalties are deductible', 'false', 'boolean', 'Not deductible (except compensation for damages or breach of contract).', 'Federal Decree-Law No. 47 of 2022 (Corporate Tax)', 'https://tax.gov.ae/en/legislation.aspx', '2023-06-01'),
  ('ct.deduction.non_qualifying_donations', 'CT', 'Donations to non-qualifying bodies are deductible', 'false', 'boolean', 'Not deductible.', 'Federal Decree-Law No. 47 of 2022 (Corporate Tax)', 'https://tax.gov.ae/en/legislation.aspx', '2023-06-01'),
  ('ct.interest.ebitda_share', 'CT', 'Net interest cap: share of adjusted EBITDA', '3000', 'basis_points', 'Net interest expense is deductible up to the GREATER of 30% of adjusted EBITDA or AED 12,000,000.', 'Federal Decree-Law No. 47 of 2022 (Corporate Tax)', 'https://tax.gov.ae/en/legislation.aspx', '2023-06-01'),
  ('ct.interest.fixed_cap', 'CT', 'Net interest cap: fixed amount', '1200000000', 'fils', 'AED 12,000,000. The greater of this and 30% of adjusted EBITDA applies.', 'Federal Decree-Law No. 47 of 2022 (Corporate Tax)', 'https://tax.gov.ae/en/legislation.aspx', '2023-06-01'),
  ('ct.interest.carry_forward_years', 'CT', 'Disallowed net interest carried forward for up to', '10', 'years', 'The disallowed excess can be carried forward for up to 10 years.', 'Federal Decree-Law No. 47 of 2022 (Corporate Tax)', 'https://tax.gov.ae/en/legislation.aspx', '2023-06-01'),
  ('ct.losses.offset_share', 'CT', 'Tax losses: maximum offset', '7500', 'basis_points', 'Losses can offset up to 75% of taxable income in a period, before relief.', 'Federal Decree-Law No. 47 of 2022 (Corporate Tax)', 'https://tax.gov.ae/en/legislation.aspx', '2023-06-01'),
  ('ct.qfzp.qualifying_rate', 'CT', 'QFZP: rate on qualifying income', '0', 'basis_points', '0% on qualifying income.', 'Federal Decree-Law No. 47 of 2022 (Corporate Tax)', 'https://tax.gov.ae/en/legislation.aspx', '2023-06-01'),
  ('ct.qfzp.non_qualifying_rate', 'CT', 'QFZP: rate on non-qualifying income', '900', 'basis_points', '9% on non-qualifying income.', 'Federal Decree-Law No. 47 of 2022 (Corporate Tax)', 'https://tax.gov.ae/en/legislation.aspx', '2023-06-01'),
  ('ct.qfzp.de_minimis_share', 'CT', 'QFZP de minimis: non-qualifying revenue share', '500', 'basis_points', 'QFZP status is lost if non-qualifying revenue exceeds 5% of total revenue or AED 5,000,000, whichever is LOWER.', 'Federal Decree-Law No. 47 of 2022 (Corporate Tax)', 'https://tax.gov.ae/en/legislation.aspx', '2023-06-01'),
  ('ct.qfzp.de_minimis_amount', 'CT', 'QFZP de minimis: non-qualifying revenue amount', '500000000', 'fils', 'AED 5,000,000 (the lower of this and 5% of total revenue applies).', 'Federal Decree-Law No. 47 of 2022 (Corporate Tax)', 'https://tax.gov.ae/en/legislation.aspx', '2023-06-01'),
  ('ct.records.retention_years', 'CT', 'Record keeping period', '7', 'years', 'Keep records for 7 years from the end of the tax period.', 'Federal Decree-Law No. 47 of 2022 (Corporate Tax)', 'https://tax.gov.ae/en/legislation.aspx', '2023-06-01'),
-- VAT (Federal Decree-Law No. 8 of 2017 as amended by Federal Decree-Law No. 16 of 2025, in force 1 January 2026)
  ('vat.rate.standard', 'VAT', 'VAT standard rate', '500', 'basis_points', '5%.', 'Federal Decree-Law No. 8 of 2017 as amended by Federal Decree-Law No. 16 of 2025', 'https://tax.gov.ae/en/legislation.aspx', '2026-01-01'),
  ('vat.registration.mandatory_threshold', 'VAT', 'VAT mandatory registration threshold', '37500000', 'fils', 'Must register if taxable supplies and imports are MORE than AED 375,000 in the past 12 months, or are expected to be in the next 30 days.', 'Federal Decree-Law No. 8 of 2017 as amended by Federal Decree-Law No. 16 of 2025', 'https://tax.gov.ae/en/legislation.aspx', '2026-01-01'),
  ('vat.registration.lookback_months', 'VAT', 'VAT mandatory registration: look-back period', '12', 'months', 'Taxable supplies and imports in the past 12 months.', 'Federal Decree-Law No. 8 of 2017 as amended by Federal Decree-Law No. 16 of 2025', 'https://tax.gov.ae/en/legislation.aspx', '2026-01-01'),
  ('vat.registration.lookahead_days', 'VAT', 'VAT mandatory registration: look-ahead period', '30', 'days', '... or expected in the next 30 days.', 'Federal Decree-Law No. 8 of 2017 as amended by Federal Decree-Law No. 16 of 2025', 'https://tax.gov.ae/en/legislation.aspx', '2026-01-01'),
  ('vat.registration.days_to_apply', 'VAT', 'VAT mandatory registration: apply within', '30', 'days', 'Apply within 30 days of passing the threshold.', 'Federal Decree-Law No. 8 of 2017 as amended by Federal Decree-Law No. 16 of 2025', 'https://tax.gov.ae/en/legislation.aspx', '2026-01-01'),
  ('vat.registration.voluntary_threshold', 'VAT', 'VAT voluntary registration threshold', '18750000', 'fils', 'May register voluntarily above AED 187,500 of supplies or expenses.', 'Federal Decree-Law No. 8 of 2017 as amended by Federal Decree-Law No. 16 of 2025', 'https://tax.gov.ae/en/legislation.aspx', '2026-01-01'),
  ('vat.penalty.late_registration', 'VAT', 'VAT late registration penalty', '1000000', 'fils', 'AED 10,000.', 'Federal Decree-Law No. 8 of 2017 as amended by Federal Decree-Law No. 16 of 2025', 'https://tax.gov.ae/en/legislation.aspx', '2026-01-01'),
  ('vat.return.days_after_period_end', 'VAT', 'VAT return and payment deadline', '28', 'days', 'By the 28th day after the end of the tax period.', 'Federal Decree-Law No. 8 of 2017 as amended by Federal Decree-Law No. 16 of 2025', 'https://tax.gov.ae/en/legislation.aspx', '2026-01-01'),
  ('vat.deregistration.business_days_after_event', 'VAT', 'VAT deregistration: apply within', '20', 'business_days', 'Apply within 20 business days of the event (e.g. stopping taxable supplies, falling below the threshold).', 'Federal Decree-Law No. 8 of 2017 as amended by Federal Decree-Law No. 16 of 2025', 'https://tax.gov.ae/en/legislation.aspx', '2026-01-01'),
  ('vat.penalty.late_deregistration_per_month', 'VAT', 'VAT late deregistration penalty per month late', '100000', 'fils', 'AED 1,000 for each month late, capped at AED 10,000.', 'Federal Decree-Law No. 8 of 2017 as amended by Federal Decree-Law No. 16 of 2025', 'https://tax.gov.ae/en/legislation.aspx', '2026-01-01'),
  ('vat.penalty.late_deregistration_cap', 'VAT', 'VAT late deregistration penalty cap', '1000000', 'fils', 'Capped at AED 10,000.', 'Federal Decree-Law No. 8 of 2017 as amended by Federal Decree-Law No. 16 of 2025', 'https://tax.gov.ae/en/legislation.aspx', '2026-01-01'),
  ('vat.reverse_charge.self_invoicing_required', 'VAT', 'Self-invoicing required for reverse-charge supplies', 'false', 'boolean', 'From 1 January 2026, self-invoicing for reverse-charge supplies is no longer required.', 'Federal Decree-Law No. 8 of 2017 as amended by Federal Decree-Law No. 16 of 2025', 'https://tax.gov.ae/en/legislation.aspx', '2026-01-01'),
  ('vat.excess_input_tax.expiry_years', 'VAT', 'Excess recoverable input tax expires after', '5', 'years', 'Can be carried forward or refunded for 5 years from the end of the tax period it arose in; after that it expires.', 'Federal Decree-Law No. 8 of 2017 as amended by Federal Decree-Law No. 16 of 2025', 'https://tax.gov.ae/en/legislation.aspx', '2026-01-01'),
  ('vat.tax_invoice.days_after_supply', 'VAT', 'Tax invoice must be issued within', '14', 'days', 'Within 14 days of the date of supply.', 'Federal Decree-Law No. 8 of 2017 as amended by Federal Decree-Law No. 16 of 2025', 'https://tax.gov.ae/en/legislation.aspx', '2026-01-01'),
-- Tax procedures (Federal Decree-Law No. 17 of 2025, in force 1 January 2026; Executive Regulation amended by Cabinet Decision No. 17 of 2026, in force 1 April 2026)
  ('proc.tax_record_update.business_days', 'PROCEDURES', 'Update the tax record (EmaraTax amendment) within', '20', 'business_days', 'Within 20 business days of the change.', 'Federal Decree-Law No. 17 of 2025 (Tax Procedures); Executive Regulation as amended by Cabinet Decision No. 17 of 2026', 'https://tax.gov.ae/en/legislation.aspx', '2026-01-01'),
  ('proc.reconsideration.business_days', 'PROCEDURES', 'Reconsideration request within', '40', 'business_days', 'Within 40 business days of the FTA decision.', 'Federal Decree-Law No. 17 of 2025 (Tax Procedures); Executive Regulation as amended by Cabinet Decision No. 17 of 2026', 'https://tax.gov.ae/en/legislation.aspx', '2026-01-01'),
  ('proc.reconsideration.fta_reply_business_days', 'PROCEDURES', 'FTA reply to a reconsideration within', '45', 'business_days', 'The FTA has up to 45 business days to reply (it can extend).', 'Federal Decree-Law No. 17 of 2025 (Tax Procedures); Executive Regulation as amended by Cabinet Decision No. 17 of 2026', 'https://tax.gov.ae/en/legislation.aspx', '2026-01-01'),
  ('proc.refund.claim_years', 'PROCEDURES', 'Refund claim within', '5', 'years', 'Within 5 years from the end of the relevant tax period, otherwise the right expires.', 'Federal Decree-Law No. 17 of 2025 (Tax Procedures)', 'https://tax.gov.ae/en/legislation.aspx', '2026-01-01'),
  ('proc.refund.transitional_deadline', 'PROCEDURES', 'Transitional refund claims: file by', '2026-12-31', 'date', 'Refund or credit claims whose 5-year period has expired, or expires by 31 December 2026, can be filed until 31 December 2026 (roughly tax years 2018 to 2020).', 'Federal Decree-Law No. 17 of 2025 (Tax Procedures)', 'https://tax.gov.ae/en/legislation.aspx', '2026-01-01'),
  ('proc.refund.fta_decision_business_days', 'PROCEDURES', 'FTA refund decision within', '20', 'business_days', 'Within 20 business days of the application (the FTA can extend).', 'Federal Decree-Law No. 17 of 2025 (Tax Procedures); Executive Regulation as amended by Cabinet Decision No. 17 of 2026', 'https://tax.gov.ae/en/legislation.aspx', '2026-01-01'),
  ('proc.refund.repayment_business_days', 'PROCEDURES', 'Refund repayment starts within', '5', 'business_days', 'Within 5 business days of approval.', 'Federal Decree-Law No. 17 of 2025 (Tax Procedures); Executive Regulation as amended by Cabinet Decision No. 17 of 2026', 'https://tax.gov.ae/en/legislation.aspx', '2026-01-01'),
  ('proc.voluntary_disclosure.over_claimed_refund_business_days', 'PROCEDURES', 'Voluntary disclosure for an over-claimed refund within', '20', 'business_days', 'Within 20 business days of becoming aware.', 'Federal Decree-Law No. 17 of 2025 (Tax Procedures); Executive Regulation as amended by Cabinet Decision No. 17 of 2026', 'https://tax.gov.ae/en/legislation.aspx', '2026-01-01'),
  ('proc.voluntary_disclosure.small_excess_limit', 'PROCEDURES', 'Over-claimed refund small enough to fix in the next return', '1000000', 'fils', 'If the excess is AED 10,000 or less and can be fixed in the next return, the return can be used instead of a voluntary disclosure.', 'Federal Decree-Law No. 17 of 2025 (Tax Procedures); Executive Regulation as amended by Cabinet Decision No. 17 of 2026', 'https://tax.gov.ae/en/legislation.aspx', '2026-01-01'),
  ('proc.audit.window_years', 'PROCEDURES', 'FTA audit and assessment window', '5', 'years', '5 years from the end of the tax period (with exceptions).', 'Federal Decree-Law No. 17 of 2025 (Tax Procedures)', 'https://tax.gov.ae/en/legislation.aspx', '2026-01-01'),
-- Administrative penalties (Cabinet Decision No. 129 of 2025, in force 14 April 2026).
-- The versions before 14 April 2026 are NOT loaded yet: the tax team must supply them.
  ('pen.late_payment.annual_rate', 'PENALTIES', 'Late payment of payable tax: rate per year', '1400', 'basis_points', '14% per year (about 1.167% per month) on the unpaid tax.', 'Cabinet Decision No. 129 of 2025', 'https://tax.gov.ae/en/legislation.aspx', '2026-04-14'),
  ('pen.late_filing.first', 'PENALTIES', 'Late return filing: first time', '100000', 'fils', 'AED 1,000.', 'Cabinet Decision No. 129 of 2025', 'https://tax.gov.ae/en/legislation.aspx', '2026-04-14'),
  ('pen.late_filing.repeat', 'PENALTIES', 'Late return filing: repeated within 24 months', '200000', 'fils', 'AED 2,000.', 'Cabinet Decision No. 129 of 2025', 'https://tax.gov.ae/en/legislation.aspx', '2026-04-14'),
  ('pen.tax_record_update.first', 'PENALTIES', 'Failure to update the tax record: first time', '100000', 'fils', 'AED 1,000.', 'Cabinet Decision No. 129 of 2025', 'https://tax.gov.ae/en/legislation.aspx', '2026-04-14'),
  ('pen.tax_record_update.repeat', 'PENALTIES', 'Failure to update the tax record: repeated within 24 months', '500000', 'fils', 'AED 5,000.', 'Cabinet Decision No. 129 of 2025', 'https://tax.gov.ae/en/legislation.aspx', '2026-04-14'),
  ('pen.repeat_window_months', 'PENALTIES', 'Repeat window for higher penalties', '24', 'months', 'A violation repeated within 24 months gets the higher penalty.', 'Cabinet Decision No. 129 of 2025', 'https://tax.gov.ae/en/legislation.aspx', '2026-04-14'),
  ('pen.incorrect_return', 'PENALTIES', 'Incorrect tax return', '50000', 'fils', 'AED 500. Waived if corrected before the due date, or by voluntary disclosure with no tax difference.', 'Cabinet Decision No. 129 of 2025', 'https://tax.gov.ae/en/legislation.aspx', '2026-04-14'),
  ('pen.voluntary_disclosure.monthly_rate', 'PENALTIES', 'Voluntary disclosure: per month on the tax difference', '100', 'basis_points', '1% per month on the tax difference, from the due date until submission.', 'Cabinet Decision No. 129 of 2025', 'https://tax.gov.ae/en/legislation.aspx', '2026-04-14'),
  ('pen.post_audit_disclosure.fixed_rate', 'PENALTIES', 'Disclosure after an audit notice: fixed', '1500', 'basis_points', '15% fixed, plus 1% per month.', 'Cabinet Decision No. 129 of 2025', 'https://tax.gov.ae/en/legislation.aspx', '2026-04-14'),
  ('pen.post_audit_disclosure.monthly_rate', 'PENALTIES', 'Disclosure after an audit notice: per month', '100', 'basis_points', '1% per month, on top of the 15% fixed.', 'Cabinet Decision No. 129 of 2025', 'https://tax.gov.ae/en/legislation.aspx', '2026-04-14'),
  ('pen.record_keeping.first', 'PENALTIES', 'Record keeping failure: first time', '1000000', 'fils', 'AED 10,000.', 'Cabinet Decision No. 129 of 2025', 'https://tax.gov.ae/en/legislation.aspx', '2026-04-14'),
  ('pen.record_keeping.repeat', 'PENALTIES', 'Record keeping failure: repeated within 24 months', '2000000', 'fils', 'AED 20,000.', 'Cabinet Decision No. 129 of 2025', 'https://tax.gov.ae/en/legislation.aspx', '2026-04-14'),
  ('pen.einvoice_failure.per_case', 'PENALTIES', 'E-invoice or e-credit note procedure failure, per case', '250000', 'fils', 'AED 2,500 per case.', 'Cabinet Decision No. 129 of 2025', 'https://tax.gov.ae/en/legislation.aspx', '2026-04-14'),
-- Transfer pricing
  ('tp.master_local_file.revenue_threshold', 'TP', 'Master file and local file: business revenue of at least', '20000000000', 'fils', 'Required if the business''s revenue is AED 200,000,000 or more, OR it is part of a group with consolidated revenue of AED 3,150,000,000 or more.', 'Federal Decree-Law No. 47 of 2022 (Corporate Tax)', 'https://tax.gov.ae/en/legislation.aspx', '2023-06-01'),
  ('tp.master_local_file.group_revenue_threshold', 'TP', 'Master file and local file: group consolidated revenue of at least', '315000000000', 'fils', 'AED 3,150,000,000 or more.', 'Federal Decree-Law No. 47 of 2022 (Corporate Tax)', 'https://tax.gov.ae/en/legislation.aspx', '2023-06-01'),
  ('tp.master_local_file.days_to_provide', 'TP', 'Give the master/local file to the FTA within', '30', 'days', 'Within 30 days of the FTA''s request.', 'Federal Decree-Law No. 47 of 2022 (Corporate Tax)', 'https://tax.gov.ae/en/legislation.aspx', '2023-06-01'),
-- E-invoicing (Ministerial Decisions No. 243 and 244 of 2025, as amended May 2026)
  ('einv.large.revenue_threshold', 'EINV', 'E-invoicing large group: revenue of at least', '5000000000', 'fils', 'Revenue of AED 50,000,000 or more.', 'Ministerial Decisions No. 243 and 244 of 2025, as amended May 2026', 'https://tax.gov.ae/en/legislation.aspx', '2026-05-01'),
  ('einv.large.appoint_asp_by', 'EINV', 'E-invoicing large group: appoint an Accredited Service Provider by', '2026-10-30', 'date', '30 October 2026 (moved from 31 July 2026).', 'Ministerial Decisions No. 243 and 244 of 2025, as amended May 2026', 'https://tax.gov.ae/en/legislation.aspx', '2026-05-01'),
  ('einv.large.go_live', 'EINV', 'E-invoicing large group: go-live', '2027-01-01', 'date', '1 January 2027.', 'Ministerial Decisions No. 243 and 244 of 2025, as amended May 2026', 'https://tax.gov.ae/en/legislation.aspx', '2026-05-01'),
  ('einv.small.appoint_asp_by', 'EINV', 'E-invoicing revenue under AED 50M: appoint an Accredited Service Provider by', '2027-03-31', 'date', '31 March 2027.', 'Ministerial Decisions No. 243 and 244 of 2025, as amended May 2026', 'https://tax.gov.ae/en/legislation.aspx', '2026-05-01'),
  ('einv.small.go_live', 'EINV', 'E-invoicing revenue under AED 50M: go-live', '2027-07-01', 'date', '1 July 2027.', 'Ministerial Decisions No. 243 and 244 of 2025, as amended May 2026', 'https://tax.gov.ae/en/legislation.aspx', '2026-05-01'),
  ('einv.government.appoint_asp_by', 'EINV', 'E-invoicing government entities: appoint an Accredited Service Provider by', '2027-03-31', 'date', '31 March 2027.', 'Ministerial Decisions No. 243 and 244 of 2025, as amended May 2026', 'https://tax.gov.ae/en/legislation.aspx', '2026-05-01'),
  ('einv.government.go_live', 'EINV', 'E-invoicing government entities: go-live', '2027-10-01', 'date', '1 October 2027.', 'Ministerial Decisions No. 243 and 244 of 2025, as amended May 2026', 'https://tax.gov.ae/en/legislation.aspx', '2026-05-01'),
-- Pillar Two / DMTT (on hold: stored only, nothing is built on these yet)
  ('p2.group_revenue_threshold', 'P2', 'Pillar Two in scope: consolidated group revenue of at least', '750000000', 'eur', 'EUR 750 million in at least 2 of the 4 previous years.', 'UAE DMTT rules; FTA Decision No. 12 of 2026', 'https://tax.gov.ae/en/legislation.aspx', '2025-01-01'),
  ('p2.years_over_threshold', 'P2', 'Pillar Two in scope: years over the threshold', '2', 'count', 'In at least 2 of the 4 previous years.', 'UAE DMTT rules', 'https://tax.gov.ae/en/legislation.aspx', '2025-01-01'),
  ('p2.lookback_years', 'P2', 'Pillar Two in scope: years looked back', '4', 'years', 'The 4 previous years.', 'UAE DMTT rules', 'https://tax.gov.ae/en/legislation.aspx', '2025-01-01'),
  ('p2.minimum_etr', 'P2', 'Pillar Two minimum effective tax rate', '1500', 'basis_points', '15%.', 'UAE DMTT rules', 'https://tax.gov.ae/en/legislation.aspx', '2025-01-01'),
  ('p2.registration.months_after_first_year_end', 'P2', 'DMTT registration within', '7', 'months', '7 months after the end of the first in-scope financial year.', 'UAE DMTT rules; FTA Decision No. 12 of 2026', 'https://tax.gov.ae/en/legislation.aspx', '2025-01-01'),
  ('p2.registration.transitional_deadline', 'P2', 'DMTT transitional registration deadline', '2026-11-30', 'date', '30 November 2026.', 'FTA Decision No. 12 of 2026', 'https://tax.gov.ae/en/legislation.aspx', '2025-01-01'),
  ('p2.return.months_after_year_end', 'P2', 'DMTT return and payment', '15', 'months', '15 months after year end.', 'UAE DMTT rules', 'https://tax.gov.ae/en/legislation.aspx', '2025-01-01'),
  ('p2.return.first_year_months', 'P2', 'DMTT return and payment for the first year', '18', 'months', '18 months after year end for the first year.', 'UAE DMTT rules', 'https://tax.gov.ae/en/legislation.aspx', '2025-01-01');

-- -----------------------------------------------------------------------------
-- Deadline rules: which tax rule gives each service its legal deadline.
-- Services with no rule in section 5A are 'manual' ("Enter deadline manually").
-- -----------------------------------------------------------------------------
insert into public.deadline_rules (service_id, description, rule_type, tax_rule_key, event_label)
select s.id, v.description, v.rule_type, v.tax_rule_key, v.event_label
from (values
  ('CT-1.1',  'Within 3 months of incorporation (resident / free zone company incorporated on or after 1 March 2024). Other registration cases need the deadline entered manually.', 'months_after_event', 'ct.registration.resident_company.months_after_incorporation', 'Date of incorporation'),
  ('CT-1.2',  'Within 3 months of cessation', 'months_after_event', 'ct.deregistration.months_after_cessation', 'Date of cessation'),
  ('CT-1.3',  'Within 20 business days of the change', 'business_days_after_event', 'proc.tax_record_update.business_days', 'Date of the change'),
  ('CT-1.4',  'Within 9 months of the end of the tax period', 'months_after_year_end', 'ct.return.months_after_period_end', null),
  ('CT-1.5',  'Within 40 business days of the FTA decision', 'business_days_after_event', 'proc.reconsideration.business_days', 'Date of the FTA decision'),
  ('CT-1.6',  'No legal deadline in the rules: enter it manually', 'manual', null, null),
  ('CT-1.7',  'No legal deadline: advisory work', 'manual', null, null),
  ('VAT-2.1', 'Within 30 days of passing AED 375,000', 'days_after_event', 'vat.registration.days_to_apply', 'Date the registration threshold was passed'),
  ('VAT-2.2', 'Within 20 business days of the event', 'business_days_after_event', 'vat.deregistration.business_days_after_event', 'Date of the event (e.g. stopped taxable supplies)'),
  ('VAT-2.3', 'Within 20 business days of the change', 'business_days_after_event', 'proc.tax_record_update.business_days', 'Date of the change'),
  ('VAT-2.4', 'By the 28th day after the end of the tax period', 'days_after_period_end', 'vat.return.days_after_period_end', null),
  ('VAT-2.5', 'Within 5 years from the end of the tax period the refund relates to', 'months_after_event', 'proc.refund.claim_years', 'End of the tax period the refund relates to'),
  ('VAT-2.6', 'No legal deadline: advisory work', 'manual', null, null),
  ('VAT-2.7', 'Within 40 business days of the FTA decision', 'business_days_after_event', 'proc.reconsideration.business_days', 'Date of the FTA decision'),
  ('VAT-2.8', 'No legal deadline in the rules: enter it manually', 'manual', null, null),
  ('VAT-2.9', 'No legal deadline: advisory work', 'manual', null, null),
  ('TP-3.1',  'No legal deadline: FinApt''s 7-day turnaround is tracked by the tracker', 'manual', null, null),
  ('TP-3.2',  'No legal deadline: advisory work', 'manual', null, null),
  ('EINV-1',  'Dates depend on the client''s e-invoicing group (shown on the engagement)', 'manual', null, null)
) as v(code, description, rule_type, tax_rule_key, event_label)
join public.services s on s.code = v.code;

-- -----------------------------------------------------------------------------
-- Operational settings (not tax law). Admin edits these in Settings.
-- Values left null were not given in the brief and must be set by FinApt.
-- -----------------------------------------------------------------------------
insert into public.settings (key, value, label, description, category) values
  ('shift_deadline_on_holiday', 'false', 'Move deadlines that fall on a non-working day', 'Off: the legal date is shown with a note "falls on a non-working day". The tax team decides.', 'deadlines'),
  ('weekend_days', '["SAT", "SUN"]', 'Weekend days', 'UAE weekend. Used for business-day counting.', 'deadlines'),
  ('holidays_reminder_month_day', '"12-01"', 'Warn if next year''s holidays are missing from', 'Dashboard warning (Admin) if next year''s public holidays have not been entered by this date (MM-DD).', 'deadlines'),
  ('due_soon_days', '14', 'Due soon window (days)', 'Dashboard card "Due in 14 days".', 'dashboard'),
  ('client_missing_docs_reminder_days', '[3, 7, 14]', 'Client reminders for missing documents (days)', 'After the last one the client is marked "Not responding".', 'reminders'),
  ('staff_deadline_reminder_days', '[14, 7, 1]', 'Staff reminders before a deadline (days)', null, 'reminders'),
  ('no_update_alert_days', '14', 'Task with no update after (days)', null, 'reminders'),
  ('client_silent_alert_days', '14', 'Client silent after (days)', null, 'reminders'),
  ('proposal_no_reply_days', '14', 'Proposal with no reply after (days)', null, 'proposals'),
  ('document_expiry_warning_days', '30', 'Warn about expiring licences / IDs (days before)', null, 'reminders'),
  ('renewal_reminder_days_before', '30', 'Licence and retainer renewals: remind (days before)', null, 'reminders'),
  ('threshold_warning_percent', '90', 'Warn when a client reaches this % of a threshold', 'Used for the VAT registration and Small Business Relief thresholds.', 'dashboard'),
  ('invoice_to_raise_alert_days', '10', 'Invoice still "To raise" after (days)', 'The law allows 14 days from the date of supply.', 'payments'),
  ('invoice_overdue_client_reminder_days', '[7, 14, 30]', 'Client reminders for overdue invoices (days past due)', null, 'payments'),
  ('invoice_overdue_head_alert_days', '30', 'Alert the Head of department for invoices overdue by (days)', null, 'payments'),
  ('invoice_payment_days', 'null', 'Invoice payment terms (days)', 'Days from issue to due date. To be set by FinApt.', 'payments'),
  ('min_fee_for_approval_fils', 'null', 'Minimum fee before Head approval (fils)', 'Any proposal fee below this needs the Head of department''s approval. To be set by FinApt.', 'proposals'),
  ('proposal_validity_days', 'null', 'Proposal valid for (days)', 'To be set by FinApt.', 'proposals'),
  ('idle_logout_hours', '8', 'Log staff out after idle (hours)', null, 'security'),
  ('signed_url_seconds', '600', 'Document links expire after (seconds)', 'Signed links to client documents.', 'security'),
  ('login_max_attempts', '5', 'Failed logins allowed', 'Within the login window below, per email address.', 'security'),
  ('login_window_minutes', '15', 'Login window (minutes)', null, 'security'),
  ('company_name', '"FinApt Group"', 'Company name', 'Shown on proposals and invoices.', 'company'),
  ('company_address', 'null', 'Company address', 'Shown on proposals and tax invoices.', 'company'),
  ('company_trn', 'null', 'Company VAT TRN', 'Required on every tax invoice.', 'company'),
  ('company_email', 'null', 'Company email', null, 'company'),
  ('company_phone', 'null', 'Company phone', null, 'company'),
  ('email_sender_name', '"FinApt Tax"', 'Email sender name', null, 'email'),
  ('email_reply_to', 'null', 'Reply-to address', null, 'email'),
  ('demo_loaded', 'false', 'Demo data loaded', 'Set by npm run seed. Shows the DEMO DATA banner.', 'system');

-- -----------------------------------------------------------------------------
-- Document checklists, generated from docs/Tax_Services_Details.docx.
-- "required = false" where the document says (if applicable), (where relevant), etc.
-- -----------------------------------------------------------------------------
-- CT-1.1 Corporate Tax Registration: 7 documents, 4 information items
insert into public.service_checklist_items (service_id, kind, label, required, sort_order)
select s.id, v.kind, v.label, v.required, v.sort_order from public.services s, (values
  ('document', 'Valid Trade License', true, 1),
  ('document', 'MOA / AOA', true, 2),
  ('document', 'Certificate of Incorporation', true, 3),
  ('document', 'Passport copy of shareholders / owners', true, 4),
  ('document', 'Emirates ID copy of shareholders', true, 5),
  ('document', 'Passport and Emirates ID of authorized signatory', true, 6),
  ('document', 'Authorization Letter / Power of Attorney (if applicable)', false, 7),
  ('information', 'Contact Number and Email Address', true, 8),
  ('information', 'Details of Ultimate Parent Company (if applicable)', false, 9),
  ('information', 'Details of Immediate Parent Company (if applicable)', false, 10),
  ('information', 'Details of Authorized Signatory', true, 11)
) as v(kind, label, required, sort_order) where s.code = 'CT-1.1';

-- CT-1.2 Corporate Tax Deregistration: 6 documents, 2 information items
insert into public.service_checklist_items (service_id, kind, label, required, sort_order)
select s.id, v.kind, v.label, v.required, v.sort_order from public.services s, (values
  ('document', 'Trade License Cancellation Certificate', true, 1),
  ('document', 'Liquidation Certificate', true, 2),
  ('document', 'Financial Statements (IFRS-based) up to the cessation date', true, 3),
  ('document', 'Management Accounts (where applicable)', false, 4),
  ('document', 'Proof of business cessation', true, 5),
  ('document', 'Authorized signatory''s documents', true, 6),
  ('information', 'Reason for Deregistration', true, 7),
  ('information', 'Date of Business Cessation', true, 8)
) as v(kind, label, required, sort_order) where s.code = 'CT-1.2';

-- CT-1.3 Corporate Tax Amendment: 5 documents, 2 information items
insert into public.service_checklist_items (service_id, kind, label, required, sort_order)
select s.id, v.kind, v.label, v.required, v.sort_order from public.services s, (values
  ('document', 'Updated Trade License (if amended)', false, 1),
  ('document', 'Updated MOA / AOA (if applicable)', false, 2),
  ('document', 'Updated Shareholder Documents (if applicable)', false, 3),
  ('document', 'Updated Passport / Emirates ID of Authorized Signatory (if applicable)', false, 4),
  ('document', 'Supporting Documents for the Requested Amendment', true, 5),
  ('information', 'Effective Date of Amendment', true, 6),
  ('information', 'Details of the change in: Company Name, Business Activities, Registered Address, Shareholders / Ownership, Authorized Signatory, Financial Year, Contact Details', true, 7)
) as v(kind, label, required, sort_order) where s.code = 'CT-1.3';

-- CT-1.4 Corporate Tax Return Preparation & Filing: 4 documents, 2 information items
insert into public.service_checklist_items (service_id, kind, label, required, sort_order)
select s.id, v.kind, v.label, v.required, v.sort_order from public.services s, (values
  ('document', 'Audited Financial Statements (where audit is applicable)', false, 1),
  ('document', 'Management Accounts (where audited financial statements are not required)', false, 2),
  ('document', 'Bank Statements (if required for verification)', false, 3),
  ('document', 'Revenue Details (in case of Small Business Relief)', false, 4),
  ('information', 'Tax Period (financial year start and end dates)', true, 5),
  ('information', 'Corporate Tax Registration Number (TRN)', true, 6)
) as v(kind, label, required, sort_order) where s.code = 'CT-1.4';

-- CT-1.5 Corporate Tax Reconsideration / Complaint: 4 documents, 3 information items
insert into public.service_checklist_items (service_id, kind, label, required, sort_order)
select s.id, v.kind, v.label, v.required, v.sort_order from public.services s, (values
  ('document', 'FTA Decision / Notification', true, 1),
  ('document', 'Supporting Documents', true, 2),
  ('document', 'Correspondence with FTA', true, 3),
  ('document', 'Relevant Agreements / Financial Records', true, 4),
  ('information', 'FTA reference number and date of decision', true, 5),
  ('information', 'Grounds for reconsideration / complaint', true, 6),
  ('information', 'Deadline for submission', true, 7)
) as v(kind, label, required, sort_order) where s.code = 'CT-1.5';

-- CT-1.6 Corporate Tax Penalty Waiver / Instalment Request: 4 documents, 3 information items
insert into public.service_checklist_items (service_id, kind, label, required, sort_order)
select s.id, v.kind, v.label, v.required, v.sort_order from public.services s, (values
  ('document', 'FTA Penalty Notification', true, 1),
  ('document', 'Supporting Documents for Waiver / Instalment Request', true, 2),
  ('document', 'Medical / Financial Documents (where relevant)', false, 3),
  ('document', 'Previous FTA Correspondence', true, 4),
  ('information', 'Penalty type and amount', true, 5),
  ('information', 'Reason for the waiver / instalment request', true, 6),
  ('information', 'Proposed instalment plan (if applicable)', false, 7)
) as v(kind, label, required, sort_order) where s.code = 'CT-1.6';

-- CT-1.7 Corporate Tax Advisory & Consultation: 4 documents, 4 information items
insert into public.service_checklist_items (service_id, kind, label, required, sort_order)
select s.id, v.kind, v.label, v.required, v.sort_order from public.services s, (values
  ('document', 'Valid Trade License', true, 1),
  ('document', 'Corporate Tax Registration Certificate (if registered)', false, 2),
  ('document', 'Relevant Financial Statements / Agreements (as applicable)', false, 3),
  ('document', 'Previous FTA Correspondence (if any)', false, 4),
  ('information', 'Clear description of the query or issue', true, 5),
  ('information', 'Business activities and ownership structure', true, 6),
  ('information', 'Relevant tax period(s)', true, 7),
  ('information', 'Required timeline for advice', true, 8)
) as v(kind, label, required, sort_order) where s.code = 'CT-1.7';

-- VAT-2.1 VAT Registration: 9 documents, 4 information items
insert into public.service_checklist_items (service_id, kind, label, required, sort_order)
select s.id, v.kind, v.label, v.required, v.sort_order from public.services s, (values
  ('document', 'Valid Trade License', true, 1),
  ('document', 'MOA / AOA', true, 2),
  ('document', 'Passport copy of owners / partners', true, 3),
  ('document', 'Emirates ID copy of owners / partners', true, 4),
  ('document', 'Passport and Emirates ID of authorized signatory', true, 5),
  ('document', 'Bank account details (IBAN letter / certificate)', true, 6),
  ('document', 'Lease Agreement / Ejari', true, 7),
  ('document', 'Turnover proof (invoices, financial statements) for the last 12 months and expected next 30 days', true, 8),
  ('document', 'Customs registration details (if applicable)', false, 9),
  ('information', 'Contact Number and Email Address', true, 10),
  ('information', 'Nature of business activities', true, 11),
  ('information', 'Expected taxable turnover', true, 12),
  ('information', 'Date of first taxable supply', true, 13)
) as v(kind, label, required, sort_order) where s.code = 'VAT-2.1';

-- VAT-2.2 VAT Deregistration: 6 documents, 3 information items
insert into public.service_checklist_items (service_id, kind, label, required, sort_order)
select s.id, v.kind, v.label, v.required, v.sort_order from public.services s, (values
  ('document', 'Trade License Cancellation Certificate (if business closed)', false, 1),
  ('document', 'VAT Registration Certificate', true, 2),
  ('document', 'Final VAT Return and proof of payment of dues', true, 3),
  ('document', 'Financial Statements up to the cessation date', true, 4),
  ('document', 'Proof of turnover below the deregistration threshold (if applicable)', false, 5),
  ('document', 'Authorized signatory''s documents', true, 6),
  ('information', 'Reason for Deregistration', true, 7),
  ('information', 'Date of cessation or turnover decline', true, 8),
  ('information', 'Details of remaining assets and liabilities', true, 9)
) as v(kind, label, required, sort_order) where s.code = 'VAT-2.2';

-- VAT-2.3 VAT Registration Amendment: 5 documents, 2 information items
insert into public.service_checklist_items (service_id, kind, label, required, sort_order)
select s.id, v.kind, v.label, v.required, v.sort_order from public.services s, (values
  ('document', 'VAT Registration Certificate', true, 1),
  ('document', 'Updated Trade License (if amended)', false, 2),
  ('document', 'Updated MOA / AOA (if applicable)', false, 3),
  ('document', 'Updated Passport / Emirates ID of owners or authorized signatory', true, 4),
  ('document', 'Supporting Documents for the requested change', true, 5),
  ('information', 'Effective Date of change', true, 6),
  ('information', 'Details of change (Company Name, Address, Activities, Bank Details, Contact Details, Authorized Signatory)', true, 7)
) as v(kind, label, required, sort_order) where s.code = 'VAT-2.3';

-- VAT-2.4 VAT Return Preparation & Filing: 6 documents, 3 information items
insert into public.service_checklist_items (service_id, kind, label, required, sort_order)
select s.id, v.kind, v.label, v.required, v.sort_order from public.services s, (values
  ('document', 'Sales invoices and credit notes', true, 1),
  ('document', 'Purchase invoices and debit notes', true, 2),
  ('document', 'Bank Statements', true, 3),
  ('document', 'Import / Export customs documents', true, 4),
  ('document', 'Reverse charge transaction details', true, 5),
  ('document', 'Trial Balance / Accounting records', true, 6),
  ('information', 'VAT Registration Number (TRN)', true, 7),
  ('information', 'Tax Period', true, 8),
  ('information', 'Any adjustments or special transactions in the period', true, 9)
) as v(kind, label, required, sort_order) where s.code = 'VAT-2.4';

-- VAT-2.5 VAT Refund Claim: 6 documents, 3 information items
insert into public.service_checklist_items (service_id, kind, label, required, sort_order)
select s.id, v.kind, v.label, v.required, v.sort_order from public.services s, (values
  ('document', 'Filed VAT Return showing refundable amount', true, 1),
  ('document', 'Sales and purchase invoices supporting the claim', true, 2),
  ('document', 'Bank Statements', true, 3),
  ('document', 'Bank account details (IBAN certificate)', true, 4),
  ('document', 'Customs documents (for imports / exports)', true, 5),
  ('document', 'Previous FTA Correspondence (if any)', false, 6),
  ('information', 'VAT Registration Number (TRN)', true, 7),
  ('information', 'Tax Period and refund amount claimed', true, 8),
  ('information', 'Reason for the refund position', true, 9)
) as v(kind, label, required, sort_order) where s.code = 'VAT-2.5';

-- VAT-2.6 VAT Health Check / Compliance Review: 5 documents, 3 information items
insert into public.service_checklist_items (service_id, kind, label, required, sort_order)
select s.id, v.kind, v.label, v.required, v.sort_order from public.services s, (values
  ('document', 'VAT Registration Certificate', true, 1),
  ('document', 'Filed VAT Returns for the review period', true, 2),
  ('document', 'Sales and purchase invoices (sample or full)', true, 3),
  ('document', 'Trial Balance / General Ledger', true, 4),
  ('document', 'Previous FTA Correspondence', true, 5),
  ('information', 'Period to be reviewed', true, 6),
  ('information', 'Nature of business and supplies', true, 7),
  ('information', 'Any known VAT issues or concerns', true, 8)
) as v(kind, label, required, sort_order) where s.code = 'VAT-2.6';

-- VAT-2.7 VAT Reconsideration / Complaint: 4 documents, 3 information items
insert into public.service_checklist_items (service_id, kind, label, required, sort_order)
select s.id, v.kind, v.label, v.required, v.sort_order from public.services s, (values
  ('document', 'FTA Decision / Notification', true, 1),
  ('document', 'Supporting Documents', true, 2),
  ('document', 'Correspondence with FTA', true, 3),
  ('document', 'Relevant Invoices / Agreements / Financial Records', true, 4),
  ('information', 'FTA reference number and date of decision', true, 5),
  ('information', 'Grounds for reconsideration / complaint', true, 6),
  ('information', 'Deadline for submission', true, 7)
) as v(kind, label, required, sort_order) where s.code = 'VAT-2.7';

-- VAT-2.8 VAT Penalty Waiver / Instalment Request: 4 documents, 3 information items
insert into public.service_checklist_items (service_id, kind, label, required, sort_order)
select s.id, v.kind, v.label, v.required, v.sort_order from public.services s, (values
  ('document', 'FTA Penalty Notification', true, 1),
  ('document', 'Supporting Documents for Waiver / Instalment Request', true, 2),
  ('document', 'Medical / Financial Documents (where relevant)', false, 3),
  ('document', 'Previous FTA Correspondence', true, 4),
  ('information', 'Penalty type and amount', true, 5),
  ('information', 'Reason for the waiver / instalment request', true, 6),
  ('information', 'Proposed instalment plan (if applicable)', false, 7)
) as v(kind, label, required, sort_order) where s.code = 'VAT-2.8';

-- VAT-2.9 VAT Advisory & Consultation: 3 documents, 4 information items
insert into public.service_checklist_items (service_id, kind, label, required, sort_order)
select s.id, v.kind, v.label, v.required, v.sort_order from public.services s, (values
  ('document', 'VAT Registration Certificate (if registered)', false, 1),
  ('document', 'Relevant contracts / invoices (as applicable)', false, 2),
  ('document', 'Previous FTA Correspondence (if any)', false, 3),
  ('information', 'Clear description of the query or issue', true, 4),
  ('information', 'Nature of business and transactions', true, 5),
  ('information', 'Relevant tax period(s)', true, 6),
  ('information', 'Required timeline for advice', true, 7)
) as v(kind, label, required, sort_order) where s.code = 'VAT-2.9';

-- TP-3.1 TP Benchmarking: 4 documents, 4 information items
insert into public.service_checklist_items (service_id, kind, label, required, sort_order)
select s.id, v.kind, v.label, v.required, v.sort_order from public.services s, (values
  ('document', 'Audited Financial Statements (multiple years)', true, 1),
  ('document', 'Intercompany agreements', true, 2),
  ('document', 'Transaction details and pricing', true, 3),
  ('document', 'Segmental financial data (if available)', false, 4),
  ('information', 'Nature of the transaction being benchmarked', true, 5),
  ('information', 'Tested party and method preferred (if any)', false, 6),
  ('information', 'Functions performed, assets used and risks assumed', true, 7),
  ('information', 'Tax Period(s)', true, 8)
) as v(kind, label, required, sort_order) where s.code = 'TP-3.1';

-- TP-3.2 TP Advisory & Consultation: 3 documents, 4 information items
insert into public.service_checklist_items (service_id, kind, label, required, sort_order)
select s.id, v.kind, v.label, v.required, v.sort_order from public.services s, (values
  ('document', 'Group structure chart', true, 1),
  ('document', 'Relevant intercompany agreements (as applicable)', false, 2),
  ('document', 'Financial Statements (as applicable)', false, 3),
  ('information', 'Clear description of the query', true, 4),
  ('information', 'Nature of related party transactions', true, 5),
  ('information', 'Relevant tax period(s)', true, 6),
  ('information', 'Required timeline for advice', true, 7)
) as v(kind, label, required, sort_order) where s.code = 'TP-3.2';

-- P2-4.1 Pillar Two Applicability Assessment: 4 documents, 4 information items
insert into public.service_checklist_items (service_id, kind, label, required, sort_order)
select s.id, v.kind, v.label, v.required, v.sort_order from public.services s, (values
  ('document', 'Consolidated Financial Statements of the Ultimate Parent Entity for the preceding four financial years', true, 1),
  ('document', 'Group structure chart', true, 2),
  ('document', 'List of UAE and overseas group entities', true, 3),
  ('document', 'Previous Country-by-Country (CbC) Reports, if available', false, 4),
  ('information', 'Name and jurisdiction of Ultimate Parent Entity', true, 5),
  ('information', 'Consolidated group revenue for the preceding four financial years', true, 6),
  ('information', 'Group financial year-end', true, 7),
  ('information', 'Details of UAE group entities', true, 8)
) as v(kind, label, required, sort_order) where s.code = 'P2-4.1';

-- P2-4.2 UAE DMTT Impact Assessment: 6 documents, 5 information items
insert into public.service_checklist_items (service_id, kind, label, required, sort_order)
select s.id, v.kind, v.label, v.required, v.sort_order from public.services s, (values
  ('document', 'Consolidated Financial Statements', true, 1),
  ('document', 'Audited Financial Statements of UAE constituent entities', true, 2),
  ('document', 'Corporate Tax returns and tax computations', true, 3),
  ('document', 'Current and deferred tax calculations', true, 4),
  ('document', 'Details of tax incentives and exemptions', true, 5),
  ('document', 'Existing Pillar Two calculations, if available', false, 6),
  ('information', 'Financial year under consideration', true, 7),
  ('information', 'Accounting profit or loss of UAE constituent entities', true, 8),
  ('information', 'Corporate Tax paid or accrued', true, 9),
  ('information', 'Details of applicable tax incentives and exemptions', true, 10),
  ('information', 'Details of existing safe harbour positions, if applicable', false, 11)
) as v(kind, label, required, sort_order) where s.code = 'P2-4.2';

-- P2-4.3 UAE DMTT Registration / Deregistration: 5 documents, 6 information items
insert into public.service_checklist_items (service_id, kind, label, required, sort_order)
select s.id, v.kind, v.label, v.required, v.sort_order from public.services s, (values
  ('document', 'Corporate structure overview of the MNE group', true, 1),
  ('document', 'Proof of name and Tax Identification Number (TIN) of the Ultimate Parent Entity, if located outside the UAE', false, 2),
  ('document', 'Proof of name and TIN of the Designated Filing Entity, if located outside the UAE, where applicable', false, 3),
  ('document', 'Letter of Authorisation appointing the Domestic Designated Filing Entity (DDFE), where applicable', false, 4),
  ('document', 'Supporting documents for deregistration, where applicable', false, 5),
  ('information', 'Name of the MNE group', true, 6),
  ('information', 'Details of Ultimate Parent Entity, including jurisdiction and TIN', true, 7),
  ('information', 'Details of UAE constituent entities and their Tax Registration Numbers', true, 8),
  ('information', 'Start and end dates of the first reporting financial year', true, 9),
  ('information', 'Details of appointed DDFE, where applicable', false, 10),
  ('information', 'Details of authorised signatory', true, 11)
) as v(kind, label, required, sort_order) where s.code = 'P2-4.3';

-- P2-4.4 DMTT Computation & Compliance Filing: 9 documents, 8 information items
insert into public.service_checklist_items (service_id, kind, label, required, sort_order)
select s.id, v.kind, v.label, v.required, v.sort_order from public.services s, (values
  ('document', 'Consolidated Financial Statements', true, 1),
  ('document', 'Audited Financial Statements of UAE constituent entities', true, 2),
  ('document', 'Entity-wise Trial Balance and General Ledger', true, 3),
  ('document', 'Consolidation adjustments and supporting schedules', true, 4),
  ('document', 'Current and deferred tax workings', true, 5),
  ('document', 'Fixed Asset Register', true, 6),
  ('document', 'Payroll and employee cost details', true, 7),
  ('document', 'Details of applicable tax adjustments and elections', true, 8),
  ('document', 'Group structure chart and constituent entity details', true, 9),
  ('information', 'Reporting financial year', true, 10),
  ('information', 'Accounting standards followed', true, 11),
  ('information', 'Details of permanent and temporary differences', true, 12),
  ('information', 'Details of covered taxes', true, 13),
  ('information', 'Details of eligible payroll costs and tangible assets', true, 14),
  ('information', 'Details of applicable safe harbour elections', true, 15),
  ('information', 'Details of previous Pillar Two filings, if any', false, 16),
  ('information', 'Details of overseas filing arrangements for the Pillar Two Information Return, where applicable', false, 17)
) as v(kind, label, required, sort_order) where s.code = 'P2-4.4';

-- P2-4.5 DMTT Health Check / Compliance Review: 6 documents, 5 information items
insert into public.service_checklist_items (service_id, kind, label, required, sort_order)
select s.id, v.kind, v.label, v.required, v.sort_order from public.services s, (values
  ('document', 'Previous DMTT computations and returns', true, 1),
  ('document', 'Previously filed Pillar Two Information Returns, if available', false, 2),
  ('document', 'Consolidated and entity-wise Financial Statements', true, 3),
  ('document', 'Current and deferred tax calculations', true, 4),
  ('document', 'Existing Pillar Two documentation', true, 5),
  ('document', 'Previous FTA correspondence, if any', false, 6),
  ('information', 'Financial year(s) to be reviewed', true, 7),
  ('information', 'Details of UAE constituent entities', true, 8),
  ('information', 'Details of previous DMTT compliance', true, 9),
  ('information', 'Details of applicable safe harbour positions', true, 10),
  ('information', 'Any known compliance issues or concerns', true, 11)
) as v(kind, label, required, sort_order) where s.code = 'P2-4.5';

-- P2-4.6 DMTT Advisory & Consultation: 6 documents, 5 information items
insert into public.service_checklist_items (service_id, kind, label, required, sort_order)
select s.id, v.kind, v.label, v.required, v.sort_order from public.services s, (values
  ('document', 'Group structure chart', true, 1),
  ('document', 'Consolidated and entity-wise Financial Statements, as applicable', false, 2),
  ('document', 'Existing DMTT calculations, if available', false, 3),
  ('document', 'Relevant Corporate Tax returns and computations', true, 4),
  ('document', 'Previous FTA correspondence, if any', false, 5),
  ('document', 'Relevant agreements and restructuring documents, where applicable', false, 6),
  ('information', 'Clear description of the query or issue', true, 7),
  ('information', 'Details of the MNE group and UAE operations', true, 8),
  ('information', 'Relevant financial year(s)', true, 9),
  ('information', 'Details of relevant transactions or restructuring', true, 10),
  ('information', 'Required timeline for advice', true, 11)
) as v(kind, label, required, sort_order) where s.code = 'P2-4.6';

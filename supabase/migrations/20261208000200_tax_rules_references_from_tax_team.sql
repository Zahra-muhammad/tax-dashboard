-- =============================================================================
-- Tax rules: the tax team's answers in docs/review/Tax_Rules_For_Review (2).xlsx
-- (returned 8 Dec 2026). Only law references, their status and 7 rule names change:
-- no value, unit, date or key (guard_tax_rule_update would refuse those anyway).
-- The user's decisions of 8 Dec 2026:
--   * rules answered "Yes": the law reference is now checked ("stated"). They are NOT
--     marked confirmed here: only the Head of department confirms a rule, in the app,
--     which records who and when;
--   * corrected references are loaded as the tax team wrote them (numbers like "(302)"
--     written "No. 302", line breaks joined);
--   * audit threshold: both decisions, still "check reference" (the tax team said
--     MD 84 of 2025, effective 25 March 2025; the rule applies from 1 June 2023);
--   * VAT late deregistration: the tax team's "Cabinet Decision No. 40 of 2017, as
--     amended by Cabinet Decision No. 129 of 2025, Table 1, Item 4" goes on the versions
--     from 14 Apr 2026 (CD 129/2025 applies from that date); the 2021 to 2026 versions
--     keep Cabinet Decision No. 49 of 2021;
--   * VAT late registration from 14 Apr 2026: the tax team wrote "..., Table No." with no
--     number, so it is loaded without it and stays "check reference";
--   * the rows the tax team marked as repeated (older VAT versions) are KEPT: each covers
--     different dates, and the app needs them for periods before 2026;
--   * E-invoicing: the phase is added to each rule's name.
-- =============================================================================

-- legal_reference null = keep the reference (the tax team said "Yes")
create temporary table tax_team_answers (key text, effective_from date, legal_reference text, reference_status text);
insert into tax_team_answers values
    -- the calculator's numbers (all answered by the tax team)
    ('ct.penalty.late_registration_waiver.months', date '2023-06-01', 'FTA Public Clarification CTP006 – Late Registration Penalty Waiver', 'stated'),
    ('ct.losses.valid_from_period_start',          date '2023-06-01', 'Federal Decree-Law No. 47 of 2022, Chapter Eleven – Tax Loss Provisions, Article 37 – Tax Loss Relief', 'stated'),
    ('ct.losses.ownership_continuity_share',       date '2023-06-01', null, 'stated'),
    ('tp.connected_person.disclosure_threshold',   date '2023-06-01', null, 'stated'),
    ('tp.related_party_schedule.total_threshold',  date '2023-06-01', null, 'stated'),
    ('tp.related_party_schedule.category_threshold', date '2023-06-01', null, 'stated'),
    ('ct.audit.revenue_threshold',                 date '2023-06-01', 'Ministerial Decision No. 82 of 2023; Ministerial Decision No. 84 of 2025 (from 25 March 2025)', 'check_reference'),
    ('ct.participation.min_ownership',             date '2023-06-01', null, 'stated'),
    ('ct.participation.min_acquisition_cost',      date '2023-06-01', 'Federal Decree-Law No. 47 of 2022, Art. 23; Ministerial Decision No. 302 of 2024', 'stated'),
    ('ct.participation.min_holding_months',        date '2023-06-01', null, 'stated'),
    ('ct.participation.min_investee_tax_rate',     date '2023-06-01', null, 'stated'),
    ('ct.participation.max_non_qualifying_assets', date '2023-06-01', null, 'stated'),
    ('ct.participation.restructuring_block_years', date '2023-06-01', null, 'stated'),
    ('ct.qfzp.failure_penalty_periods',            date '2023-06-01', null, 'stated'),
    ('pen.late_filing.per_month_first_12',         date '2023-06-01', null, 'stated'),
    ('pen.late_filing.per_month_after_12',         date '2023-06-01', null, 'stated'),
    -- Corporate Tax
    ('ct.penalty.late_registration',               date '2024-03-01', null, 'stated'),
    ('ct.deregistration.months_after_cessation',   date '2023-06-01', 'FTA Decision No. 6 of 2023 (issued 7 April 2023, effective 1 June 2023)', 'stated'),
    -- VAT
    ('vat.penalty.late_registration',              date '2026-04-14', 'Cabinet Decision No. 40 of 2017, as amended by Cabinet Decision No. 129 of 2025', 'check_reference'),
    ('vat.return.days_after_period_end',           date '2026-01-01', 'Article 64, Cabinet Decision No. 52 of 2017 (Executive Regulation of Federal Decree-Law No. 8 of 2017 on VAT), as amended', 'stated'),
    ('vat.deregistration.business_days_after_event', date '2018-01-01', 'Article 21 of Federal Decree-Law No. 8 of 2017 on VAT, as amended, together with Article 14(1) of Cabinet Decision No. 52 of 2017 (the Executive Regulation)', 'stated'),
    ('vat.penalty.late_deregistration_per_month',  date '2026-04-14', 'Cabinet Decision No. 40 of 2017, as amended by Cabinet Decision No. 129 of 2025, Table 1, Item 4', 'stated'),
    ('vat.penalty.late_deregistration_cap',        date '2026-04-14', 'Cabinet Decision No. 40 of 2017, as amended by Cabinet Decision No. 129 of 2025, Table 1, Item 4', 'stated'),
    -- Transfer pricing
    ('tp.master_local_file.revenue_threshold',     date '2023-06-01', 'Ministerial Decision No. 97 of 2023, issued under Article 55 of Federal Decree-Law No. 47 of 2022', 'stated'),
    ('tp.master_local_file.group_revenue_threshold', date '2023-06-01', 'Ministerial Decision No. 97 of 2023 (Transfer Pricing Documentation), under Article 55 of Federal Decree-Law No. 47 of 2022', 'stated'),
    ('tp.master_local_file.days_to_provide',       date '2023-06-01', 'Ministerial Decision No. 97 of 2023 (Transfer Pricing Documentation), under Article 55 of Federal Decree-Law No. 47 of 2022', 'stated'),
    -- E-invoicing
    ('einv.large.revenue_threshold',               date '2026-05-01', 'Article 5(1)(a), Ministerial Decision No. 244 of 2025, as amended by Ministerial Decision No. 66 of 2026', 'stated'),
    ('einv.large.appoint_asp_by',                  date '2026-05-01', 'Article 5(1)(a), Ministerial Decision No. 244 of 2025, as amended by Ministerial Decision No. 66 of 2026', 'stated'),
    ('einv.large.go_live',                         date '2026-05-01', 'Article 5(1)(a), Ministerial Decision No. 244 of 2025, as amended by Ministerial Decision No. 66 of 2026', 'stated'),
    ('einv.small.appoint_asp_by',                  date '2026-05-01', 'Article 5(1)(b), Ministerial Decision No. 244 of 2025', 'stated'),
    ('einv.small.go_live',                         date '2026-05-01', 'Article 5(1)(b), Ministerial Decision No. 244 of 2025', 'stated'),
    ('einv.government.appoint_asp_by',             date '2026-05-01', 'Article 5(1)(c), Ministerial Decision No. 244 of 2025', 'stated'),
    ('einv.government.go_live',                    date '2026-05-01', 'Article 5(1)(c), Ministerial Decision No. 244 of 2025', 'stated');

update public.tax_rules t
   set legal_reference = coalesce(a.legal_reference, t.legal_reference),
       reference_status = a.reference_status
  from tax_team_answers a
 where t.key = a.key and t.effective_from = a.effective_from and t.archived_at is null;

-- E-invoicing: the phase in each rule's name, as the tax team wrote it
update public.tax_rules t
   set name = v.name
  from (values
    ('einv.large.revenue_threshold',   'E-invoicing large group (Phase 1): revenue of at least'),
    ('einv.large.appoint_asp_by',      'E-invoicing large group (Phase 1): appoint an Accredited Service Provider by'),
    ('einv.large.go_live',             'E-invoicing large group (Phase 1): go-live'),
    ('einv.small.appoint_asp_by',      'E-invoicing revenue under AED 50M (Phase 2): appoint an Accredited Service Provider by'),
    ('einv.small.go_live',             'E-invoicing revenue under AED 50M (Phase 2): go-live'),
    ('einv.government.appoint_asp_by', 'E-invoicing government entities (Phase 3): appoint an Accredited Service Provider by'),
    ('einv.government.go_live',        'E-invoicing government entities (Phase 3): go-live')
  ) as v(key, name)
 where t.key = v.key and t.archived_at is null;

-- every change above must have landed, or the whole migration is undone
do $$
declare
  n integer;
begin
  -- all 33 answered rows now read as listed
  select count(*) into n from tax_team_answers;
  if n <> 33 then raise exception 'expected 33 answers, found %', n; end if;
  select count(*) into n from tax_team_answers a join public.tax_rules t
    on t.key = a.key and t.effective_from = a.effective_from and t.archived_at is null
   where t.reference_status = a.reference_status and (a.legal_reference is null or t.legal_reference = a.legal_reference);
  if n <> 33 then raise exception 'expected 33 rules updated from the answers, found %', n; end if;
  -- nothing is confirmed by this migration
  select count(*) into n from public.tax_rules where archived_at is null and confirmed_by_tax_team;
  if n <> 0 then raise exception 'no rule may be confirmed by a migration, found %', n; end if;
  -- no rule is left without a legal reference
  select count(*) into n from public.tax_rules where archived_at is null and reference_status = 'source_missing';
  if n <> 0 then raise exception 'expected no rule with a missing source, found %', n; end if;
  -- what is still "check reference": the audit threshold, the VAT late registration from
  -- 14 Apr 2026, the 4 VAT penalty versions before 14 Apr 2026, and the 8 Pillar Two rules
  select count(*) into n from public.tax_rules where archived_at is null and reference_status = 'check_reference';
  if n <> 14 then raise exception 'expected 14 rules still to check, found %', n; end if;
  select count(*) into n from public.tax_rules
   where archived_at is null and legal_reference = 'Cabinet Decision No. 40 of 2017, as amended by Cabinet Decision No. 129 of 2025, Table 1, Item 4'
     and effective_from = '2026-04-14' and key in ('vat.penalty.late_deregistration_per_month', 'vat.penalty.late_deregistration_cap');
  if n <> 2 then raise exception 'expected the 2 VAT late deregistration versions from 14 Apr 2026 to cite Table 1, Item 4, found %', n; end if;
  select count(*) into n from public.tax_rules
   where archived_at is null and effective_to = '2026-04-13' and key like 'vat.penalty.late_deregistration%'
     and legal_reference = 'Cabinet Decision No. 49 of 2021 (amending Cabinet Decision No. 40 of 2017)';
  if n <> 2 then raise exception 'expected the 2 VAT late deregistration versions to 13 Apr 2026 to keep Cabinet Decision No. 49 of 2021, found %', n; end if;
  select count(*) into n from public.tax_rules where archived_at is null and key like 'einv.%' and name like '%(Phase _)%' and reference_status = 'stated';
  if n <> 7 then raise exception 'expected 7 e-invoicing rules with their phase, found %', n; end if;
  select count(*) into n from public.tax_rules where archived_at is null and key = 'ct.audit.revenue_threshold'
     and legal_reference = 'Ministerial Decision No. 82 of 2023; Ministerial Decision No. 84 of 2025 (from 25 March 2025)';
  if n <> 1 then raise exception 'expected the audit threshold to cite both decisions, found %', n; end if;
end;
$$;

drop table tax_team_answers;

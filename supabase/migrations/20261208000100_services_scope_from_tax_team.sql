-- =============================================================================
-- Services: the tax team's scope wording and document changes (their answers in
-- docs/review/Services_For_Review (1).xlsx, returned 8 Dec 2026). The user's decisions
-- of 8 Dec 2026:
--   * the scope of work for 24 services, as the tax team wrote it, cleaned only of
--     leftovers (bits of the "Please write what we do here." placeholder, a pasted
--     "Is this conversation helpful so far?" line, spaces at the start of lines);
--   * TP-3.1 is renamed "TP Benchmarking Report";
--   * document changes: CT-1.1 and CT-1.2 labels, a new VAT-2.2 item, and a first
--     checklist for E-invoicing (EINV-1). The tax team's "FTA portal login details"
--     is asked as the portal account email only: the app has no safe place for passwords;
--   * NOT changed: P2-4.3 (UAE DMTT Registration / Deregistration). The tax team split it
--     in two, but the document lists look swapped, so it waits for their answer;
--   * NO fees: the Admin enters them in Settings -> Services.
-- Labels change in place: tasks already created keep the checklist they were given.
-- =============================================================================

-- 1. scope of work (shown on proposals) -----------------------------------------
update public.services set scope_text = $q$Creating an EmaraTax portal account using the client's email address and UAE contact number, if not already registered.
Logging into the EmaraTax portal using the client's credentials.
Filling out the CT Registration application with the required company and ownership details.
Uploading the supporting documents and submitting the application.
Tracking the application status and following up until approval.
Downloading the CT Registration Certificate and sharing it with the client.$q$ where code = 'CT-1.1';
update public.services set scope_text = $q$Collecting the required documents and information from the client, including Trade Licence Cancellation Certificate and other relevant documents.
Logging into the client's EmaraTax portal account.
Filling out the deregistration application with the required company details and reason for deregistration.
Uploading the supporting documents and submitting the application.
Tracking the application status and responding to any FTA queries until approval.
Downloading the CT Deregistration Certificate and sharing it with the client.$q$ where code = 'CT-1.2';
update public.services set scope_text = $q$Collecting the required documents and updated information from the client.
Logging into the client's EmaraTax portal account.
Filling out the Amendment application with the revised company or registration details.
Uploading the supporting documents and submitting the application.
Tracking the application status and responding to any FTA queries until approval.
Confirming the amendment status on the EmaraTax portal and sharing the updated details with the client.$q$ where code = 'CT-1.3';
update public.services set scope_text = $q$1. Collecting the required financial statements, tax information and supporting documents from the client.
2. Reviewing the financial information and preparing the Corporate Tax computation.
3. Calculating taxable income and Corporate Tax liability, including applicable reliefs and adjustments.
4. Preparing the CT Return on the basis of the tax computation.
5. Sending the CT Computation to the client for review, signature and stamp. The client reviews, signs, stamps and shares it back with us.
6. Logging into the client's EmaraTax portal account, completing the CT Return and submitting it.
7. Sharing the CT Return submission acknowledgement with the client.$q$ where code = 'CT-1.4';
update public.services set scope_text = $q$Collecting the required documents, information and supporting evidence from the client.
Reviewing the FTA decision, penalty or issue raised by the client.
Preparing the reconsideration request or complaint with relevant explanations and supporting grounds.
Sharing the draft with the client for review and approval.
Logging into the client's EmaraTax portal account, completing the application and submitting the request.
Tracking the application status and responding to any FTA queries.
Sharing the FTA decision or response with the client.$q$ where code = 'CT-1.5';
update public.services set scope_text = $q$Collecting the required documents, information and supporting evidence from the client.
Reviewing the penalty details and assessing the grounds for waiver or instalment request.
Preparing the waiver or instalment request with relevant explanations and supporting documents.
Sharing the request with the client for review and approval.
Logging into the client's EmaraTax portal account and submitting the request.
Tracking the application status and responding to any FTA queries.
Sharing the FTA decision or instalment plan details with the client.$q$ where code = 'CT-1.6';
update public.services set scope_text = $q$1. Receiving Corporate Tax queries and requirements from the client.
2. Reviewing the client's business activities and relevant financial or tax information.
3. Researching applicable Corporate Tax laws, regulations and FTA guidelines.
4. Preparing advice and responses based on the client's requirements.
5. Sharing the tax advice or consultation with the client through email or meeting.
6. Providing follow-up clarification where required.$q$ where code = 'CT-1.7';
update public.services set scope_text = $q$Creating an EmaraTax portal account using the client's email address and UAE contact number, if not already registered.
Logging into the EmaraTax portal using the client's credentials.
Filling out the VAT Registration application with the required company and ownership details.
Uploading the supporting documents and submitting the application.
Tracking the application status and following up until approval.
Downloading the VAT Registration Certificate and sharing it with the client.$q$ where code = 'VAT-2.1';
update public.services set scope_text = $q$Collecting the required documents and information from the client, including Trade Licence Cancellation Certificate and other relevant documents.
Logging into the client's EmaraTax portal account.
Filling out the deregistration application with the required company details and reason for deregistration.
Uploading the supporting documents and submitting the application.
Tracking the application status and responding to any FTA queries until approval.
Downloading the VAT Deregistration Certificate and sharing it with the client.$q$ where code = 'VAT-2.2';
update public.services set scope_text = $q$Collecting the required documents and updated information from the client.
Logging into the client's EmaraTax portal account.
Filling out the Amendment application with the revised company or registration details.
Uploading the supporting documents and submitting the application.
Tracking the application status and responding to any FTA queries until approval.
Confirming the amendment status on the EmaraTax portal and sharing the updated details with the client.$q$ where code = 'VAT-2.3';
update public.services set scope_text = $q$1. Collection & Reconciliation: Collect input VAT and output VAT details from the client and reconcile the sales figures with the Trial Balance (TB).
2. Compliance Review: Check compliance of all invoices and highlight any non-compliant invoices to the client.
3. Preparation: Prepare the VAT return in the FTA-prescribed format / sheet.
4. Review & Submission: Submit the return after getting review and final confirmation from the client.$q$ where code = 'VAT-2.4';
update public.services set scope_text = $q$1. Data Collection & Reconciliation: Collect refund data from the client and reconcile each transaction with its supporting documents.
2. Compliance Check: Verify that all invoices are valid and compliant as per UAE VAT Law.
3. Preparation & Review: Prepare the refund claim in the FTA-prescribed format and send it to the client for review.
4. Submission & Confirmation: Submit the refund application after final confirmation from the client, and inform the client once the refund is reflected in their bank account.$q$ where code = 'VAT-2.5';
update public.services set scope_text = $q$1. Kick-off Meeting: After confirmation of the proposal, conduct a kick-off meeting with the client and request all required data.
2. Facts Alignment: Review the data and discuss the facts with the client to ensure both parties are on the same page.
3. Detailed Review: Review all areas of VAT for the company and identify risks, gaps, and non-compliance.
4. Draft Report: Prepare and share the draft VAT Health Check report with the client.
5. Final Report: Address client queries, if any, and share the final report.$q$ where code = 'VAT-2.6';
update public.services set scope_text = $q$Collecting the required documents, information and supporting evidence from the client.
Reviewing the FTA decision, penalty or issue raised by the client.
Preparing the reconsideration request or complaint with relevant explanations and supporting grounds.
Sharing the draft with the client for review and approval.
Logging into the client's EmaraTax portal account, completing the application and submitting the request.
Tracking the application status and responding to any FTA queries.
Sharing the FTA decision or response with the client.$q$ where code = 'VAT-2.7';
update public.services set scope_text = $q$Collecting the required documents, information and supporting evidence from the client.
Reviewing the penalty details and assessing the grounds for waiver or instalment request.
Preparing the waiver or instalment request with relevant explanations and supporting documents.
Sharing the request with the client for review and approval.
Logging into the client's EmaraTax portal account and submitting the request.
Tracking the application status and responding to any FTA queries.
Sharing the FTA decision or instalment plan details with the client.$q$ where code = 'VAT-2.8';
update public.services set scope_text = $q$1. Kick-off Meeting: After signing of the proposal, conduct a kick-off meeting with the client to understand the transaction or query and collect all relevant facts.
2. Analysis & Draft Report: Review the facts and prepare a draft advisory report as per UAE VAT Law and Executive Regulations.
3. Client Review: Share the draft report with the client for review and incorporate any required changes.
4. Final Report: Share the final advisory report with the client.$q$ where code = 'VAT-2.9';
update public.services set scope_text = $q$1. Understanding & Data Collection: Understand the transaction to be benchmarked and collect audited financials, company details, website, intercompany transactions with agreements, and for salary benchmarking, the resume of the person.
2. Analysis & Preparation: Prepare the benchmarking analysis and report as per OECD Guidelines and UAE Transfer Pricing Law.
3. Draft Report: Share the draft report with the client for review.
4. Final Report: Incorporate client comments, if any, and share the final report after client approval.$q$ where code = 'TP-3.1';
update public.services set scope_text = $q$1. Kick-off & Fact Gathering: Conduct a kick-off meeting with the client to understand the transaction or query and collect all relevant facts, agreements, and financial data.
2. Analysis: Analyze the transaction as per OECD Guidelines and UAE Transfer Pricing Law, including arm's length principle, related party transactions, and documentation requirements.
3. Draft Advisory: Prepare and share a draft advisory report with the client for review.
4. Final Advisory: Incorporate client feedback, if any, and share the final advisory report.$q$ where code = 'TP-3.2';
update public.services set scope_text = $q$1. Data Collection: Collect group structure, consolidated financial statements, and revenue details for the last 4 years.
2. Threshold Review: Review whether the group meets the EUR 750 million consolidated revenue threshold as per OECD Guidelines and UAE Law.
3. Applicability Confirmation: Confirm and report whether Pillar Two / DMTT is applicable to the group.$q$ where code = 'P2-4.1';
update public.services set scope_text = $q$1. Entity Mapping: Identify all UAE and foreign constituent entities of the group and their activities.
2. Effective Tax Rate Review: Review the effective tax rate and potential top-up tax exposure for in-scope entities.
3. Impact Report: Prepare and share a brief impact analysis report with key observations and next steps.$q$ where code = 'P2-4.2';
update public.services set scope_text = $q$1. Data Collection & Computation: Collect required financial data and prepare DMTT computation as per UAE DMTT Law and Pillar Two rules.
2. DMTT Return Filing: Prepare and file the UAE DMTT return with the FTA.
3. Pillar Two Compliance: Assist with the preparation and filing of the Pillar Two Information Return (GIR) and relevant foreign filing notification, as applicable.
4. Review & Support: Share the draft computation and returns with the client for review and provide support until final filing.$q$ where code = 'P2-4.4';
update public.services set scope_text = $q$1. Data Collection & Review: Collect consolidated financials, group structure, and DMTT filings and review compliance as per UAE DMTT Law and OECD Pillar Two Guidelines.
2. Risk & Gap Analysis: Identify gaps, risks, and non-compliance in DMTT computation, registration, and filings.
3. Draft Report: Prepare and share a draft health check report with observations and recommendations.
4. Final Report: Incorporate client feedback and share the final report.$q$ where code = 'P2-4.5';
update public.services set scope_text = $q$1. Kick-off & Fact Gathering: Conduct a kick-off meeting to understand the transaction or query and collect all relevant facts and documents.
2. Analysis: Analyze the query as per UAE DMTT Law and OECD Pillar Two Guidelines.
3. Draft Advisory: Prepare and share a draft advisory report with the client for review.
4. Final Advisory: Revise if required and share the final advisory report.$q$ where code = 'P2-4.6';
update public.services set scope_text = $q$1. Information Gathering: Share an Information Required List with the client to collect total revenue, annual number of B2B and B2G transactions, and details of the current ERP system in use.
2. Review & Assessment: Review the information received to assess the client's e-invoicing readiness and requirements.
3. Implementation Support: Assist the client with e-invoicing implementation and linking with the FTA portal through our third-party service provider.$q$ where code = 'EINV-1';

-- 2. TP-3.1's name ---------------------------------------------------------------
update public.services set name = 'TP Benchmarking Report', short_name = 'TP Benchmarking Report' where code = 'TP-3.1';

-- 3. documents -------------------------------------------------------------------
update public.service_checklist_items i
   set label = 'Details of Authorized Signatory, e.g. email, contact number, Emirates ID & Passport'
  from public.services s
 where s.id = i.service_id and s.code = 'CT-1.1' and i.label = 'Details of Authorized Signatory' and i.archived_at is null;

update public.service_checklist_items i
   set label = 'Proof of business cessation (Signed Board resolution)'
  from public.services s
 where s.id = i.service_id and s.code = 'CT-1.2' and i.label = 'Proof of business cessation' and i.archived_at is null;

-- VAT-2.2: a new document after "Authorized signatory's documents" (sort 6); the information moves down one
update public.service_checklist_items i
   set sort_order = i.sort_order + 1
  from public.services s
 where s.id = i.service_id and s.code = 'VAT-2.2' and i.sort_order >= 7;
insert into public.service_checklist_items (service_id, kind, label, required, sort_order)
select s.id, 'document', 'Proof of business cessation (Signed Board resolution)', true, 7 from public.services s where s.code = 'VAT-2.2';

-- EINV-1: its first checklist, in the tax team's order
insert into public.service_checklist_items (service_id, kind, label, required, sort_order)
select s.id, v.kind, v.label, v.required, v.sort_order from public.services s, (values
  ('document', 'Trade License copy', true, 1),
  ('document', 'VAT Registration Certificate (TRN)', true, 2),
  ('document', 'Emirates ID / Passport copy of authorized signatory', true, 3),
  ('information', 'Total annual revenue', true, 4),
  ('information', 'Total annual number of B2B transactions', true, 5),
  ('information', 'Total annual number of B2G transactions', true, 6),
  ('information', 'Name and version of current ERP / accounting software in use', true, 7),
  ('document', 'Sample copy of current sales invoice', true, 8),
  ('document', 'Sample copy of current credit note, if any', false, 9),
  ('information', 'Details of invoicing process - manual or automated', true, 10),
  ('information', 'FTA portal account email (login details are shared outside the app)', false, 11),
  ('information', 'Contact person name, email, and mobile number for coordination', true, 12)
) as v(kind, label, required, sort_order) where s.code = 'EINV-1';

-- every change above must have landed, or the whole migration is undone
do $$
declare
  n integer;
begin
  select count(*) into n from public.services where code in ('CT-1.1', 'CT-1.2', 'CT-1.3', 'CT-1.4', 'CT-1.5', 'CT-1.6', 'CT-1.7', 'VAT-2.1', 'VAT-2.2', 'VAT-2.3', 'VAT-2.4', 'VAT-2.5', 'VAT-2.6', 'VAT-2.7', 'VAT-2.8', 'VAT-2.9', 'TP-3.1', 'TP-3.2', 'P2-4.1', 'P2-4.2', 'P2-4.4', 'P2-4.5', 'P2-4.6', 'EINV-1') and length(trim(coalesce(scope_text, ''))) > 0;
  if n <> 24 then raise exception 'expected 24 services with a scope of work, found %', n; end if;
  select count(*) into n from public.service_checklist_items i join public.services s on s.id = i.service_id
   where i.archived_at is null and ((s.code = 'CT-1.1' and i.label like 'Details of Authorized Signatory, e.g.%')
      or (s.code in ('CT-1.2', 'VAT-2.2') and i.label = 'Proof of business cessation (Signed Board resolution)'));
  if n <> 3 then raise exception 'expected 3 changed or new document labels, found %', n; end if;
  select count(*) into n from public.service_checklist_items i join public.services s on s.id = i.service_id where s.code = 'EINV-1' and i.archived_at is null;
  if n <> 12 then raise exception 'expected 12 E-invoicing checklist items, found %', n; end if;
end;
$$;

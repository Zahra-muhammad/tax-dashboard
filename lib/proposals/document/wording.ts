/**
 * The proposal's wording. FIXED: every sentence comes word for word from FinApt's
 * standard proposal (proposal-template/reference/original-wording-ABC-LLC.md), with the
 * capitals of build-reference.js where DESIGN.md records an approved difference. Only the
 * values passed in (client name, licence, tax year, …) change. Never reword, shorten, re-case
 * or "fix" anything here: tests/unit/proposal-document.test.ts compares it with the wording file.
 * Used by both the PowerPoint and the PDF.
 */

export const FOOTER_LEFT = "Strictly Private and Confidential";
export const FOOTER_CENTRE = "Proposal for Corporate Tax Related Services";
/** Other proposals: the same line with their tax ("VAT", or "Tax" for more than one). */
export const footerCentre = (taxLabel: string) => `Proposal for ${taxLabel} Related Services`;

// 1. cover
export const COVER_TITLE = "PROPOSAL FOR TAX RELATED SERVICES";
export const SUBMITTED_TO = "Submitted To: ";

// 2-3. cover letter
export const THE_MANAGEMENT = "The Management";
export const addressee = (client: string) => `${client}, UAE`;
export const SUBJECT_LABEL = "Subject:  ";
export const SUBJECT = "Proposal for Tax Related Services";
export const DEAR = "Dear Sir,";
export const letterParagraphs = (client: string): [string, string, string] => [
  `We would like to thank ${client} (“the Client”) for inviting us to provide a proposal to undertake CIT filing services. We are excited about the opportunity to partner with you and believe that we offer a unique combination of skills and experience that will serve you well. As you review our proposal, we would like to take the opportunity to highlight some of the factors we feel will provide you with value in selecting FinApt Group ("FinApt") as your panel's advisor.`,
  "We appreciate the opportunity to submit our proposal in connection with providing the aforementioned services (“Assignment”) for your consideration. We understand that the management of the company is looking for Tax-related Services. Given our firm's vast experience in fulfilling such engagements, we are pleased to submit our proposal. We look forward to taking this assignment and carrying it out well in time as practically possible for a mutually productive and long-lasting relationship.",
  "We would like to apprise you that FinApt offers a comprehensive range of auditing and financial consultancy services carefully structured to cater to specific needs. With clients across the MENA region, our professionals have an in-depth knowledge of country-specific legislative and regulatory requirements. What makes us stand out is our professionalism and due diligence. We are confident that our rich experience within the region in providing exceptional professional services to our clients will result in valuable and cost-effective service for your assignment under consideration.",
];
/**
 * Other proposals (user, 29 Dec 2026): the same three paragraphs, with the services named
 * where the CT filing letter says "CIT filing".
 */
export const letterParagraphsFor = (client: string, services: string): [string, string, string] => {
  const [p1, p2, p3] = letterParagraphs(client);
  return [p1.replace("to undertake CIT filing services", `to undertake ${services} services`), p2, p3];
};
export const CLOSING: [string, string, string] = [
  "We look forward to your valued confirmation as we consider it a privilege to be professionally associated with you and your organization.",
  "We assure you of our best services",
  "Yours faithfully",
];
export const CONFIRM = "We confirm the engagement. (the Client)";
export const AUTHORIZED_SIGNATORY = "Authorized Signatory";

// 4. contents (no header row: an approved difference, see DESIGN.md)
export const CONTENTS_TITLE = "TABLE OF CONTENT";
export const CONTENTS: [string, string, string][] = [
  ["1", "Your Requirements", "5"],
  ["2", "Proposed Methodology", "7"],
  ["3", "Project Timeline", "10"],
  ["4", "Professional Fees", "12"],
  ["5", "Our Team", "15"],
  ["6", "Annexures", "22"],
];
export const CONTENTS_ANNEXURES: [string, string][] = [
  ["Annexures 1: Direct Tax Credentials", "23"],
  ["Annexures 2: About FinApt", "25"],
  ["Annexures 3: Our Services", "29"],
  ["Annexures 4: Terms and Conditions", "37"],
];

/**
 * Other proposals: their own sections, numbered the same way. "Our Team" and the Annexures
 * follow this file's last page as they follow page 14 in the approved contents (15, 22, …).
 */
export function servicesContents(pages: { requirements: number; scope: number; fees: number; last: number }): {
  rows: [string, string, string][];
  annexures: [string, string][];
} {
  const n = pages.last;
  return {
    rows: [
      ["1", "Your Requirements", String(pages.requirements)],
      ["2", "Scope of Work", String(pages.scope)],
      ["3", "Professional Fees", String(pages.fees)],
      ["4", "Our Team", String(n + 1)],
      ["5", "Annexures", String(n + 8)],
    ],
    annexures: CONTENTS_ANNEXURES.map(([t], i): [string, string] => [t, String(n + [9, 11, 15, 23][i]!)]),
  };
}

// section dividers
export const DIVIDERS = {
  requirements: ["01", "Your Requirements"],
  methodology: ["02", "Proposed Methodology"],
  timeline: ["03", "Project Timeline"],
  fees: ["04", "Professional Fees"],
} as const;
export const SERVICES_DIVIDERS = {
  requirements: ["01", "Your Requirements"],
  scope: ["02", "Scope of Work"],
  fees: ["03", "Professional Fees"],
} as const;

// 6. your requirements
export const REQUIREMENTS_TITLE = "Your Requirements";
export const UNDERSTANDING_HEAD = "Our understanding of the engagement";
export const understanding = (v: { client: string; authority: string; licenceNo: string; activities: string; taxYear: string }): [string, string, string] => [
  `${v.client} (the Company) was registered in ${v.authority} with the license number ${v.licenceNo}.`,
  `The Company is primarily engaged in the business of ${v.activities}.`,
  `From a corporate tax filing perspective, the client requires assistance with the submission of the corporate tax return, for tax year ${v.taxYear} on the Emara Tax portal.`,
];
export const SOLUTION_HEAD = "Our proposed solution";
export const solution = (taxYear: string): [string, string, string] => [
  `Based on our understanding of the Client’s requirements, the Company requires corporate tax Return submission for the ${taxYear} tax year in accordance with applicable corporate tax laws and regulations, including Federal Decree Law No. 47 of 2022.`,
  `We will assist management with the filing of the corporate tax return on the Emara Tax portal for the ${taxYear} tax year.`,
  "A memorandum will be prepared to document our proposed scope, anticipated conclusions, and the required corporate tax disclosures.",
];

// 8. completion & filing
export const METHODOLOGY_TITLE = "Completion & Filing";
export const METHODOLOGY_INTRO =
  "We will assist with the filing and submission of the Corporate Tax Return through the Emara Tax Portal, based on the information and tax computation provided by the client. The return will be reviewed for completeness prior to submission.";
export const KEY_ACTIVITIES = "Key activities during this phase include:";
export const SCOPE_OF_WORK = "Scope of Work";
export const STEPS: [string, string, string, string, string] = [
  "Reviewing the information and tax computation provided by the client for the purpose of Corporate Tax Return filing.",
  "Completing the required fields and information in the Corporate Tax Return based on the details provided by the client.",
  "Reviewing the Corporate Tax Return for completeness and consistency prior to submission.",
  "Filing and submitting the Corporate Tax Return through the Emara Tax Portal.",
  "Providing confirmation of the Corporate Tax Return submission to the client.",
];
export const DELIVERABLES = "Deliverables";
/** Each with its icon (proposal-template/assets/icons). */
export const DELIVERABLE_ITEMS: [icon: "scale" | "file" | "stamp", text: string][] = [
  ["scale", "Key Corporate Tax implications and regulatory considerations"],
  ["file", "Corporate Tax return (prepared for submission on the Federal Tax Authority Portal)."],
  ["stamp", "Sharing the Corporate Tax filing acknowledgement with the client upon successful submission of the return."],
];

// 9. assumptions and limitations
export const ASSUMPTIONS_TITLE = "Assumptions and Limitations";
export const ASSUMPTIONS = [
  "Our scope of work and approach will be limited to the corporate tax related services as described in this proposal. The scope includes up to two iterations or follow-up discussions.",
  "VAT is not included in the scope for this engagement.",
  "Our work will be based primarily on information, documents, and explanations provided by the management and personnel of the Company. We will rely on the completeness and accuracy of such information and will not independently verify all information provided. FinApt shall not be held responsible for any consequences arising from inaccurate or incomplete information provided.",
  "The Client shall be responsible for providing timely access to tax records, supporting documents, and relevant information, and for facilitating discussions with management and personnel as required during the corporate tax computation process.",
  "Our corporate tax return submission will be based on the UAE Corporate Tax Law available at the time of filing. Any subsequent changes in legislation, interpretation, or regulatory practice will fall outside the scope of this engagement.",
  "We assume that all information and documentation provided will be in English. This proposal does not include any translation services, and any translation requirements will be treated as out of scope unless otherwise agreed.",
  "The engagement does not include representation before the Federal Tax Authority or any tax authority audits, disputes, or reassessments unless explicitly agreed in writing.",
] as const;

// 11. project timeline
export const TIMELINE_TITLE = "Project Timeline";
export const timelineIntro = (days: string) =>
  `We set out below our indicative timeline for this engagement. We expect to complete the assignment within ${days} days from when we receive all the requisite information from the Client. The tentative schedule for the delivery of the assignment is as under:`;
export const SCHEDULE_HEAD = "Project Schedule – Working Days";
export const NOTE_HEAD = "Note:-";
export const NOTE_LINES: [text: string, bullet: boolean][] = [
  ["The actual time spent on the Assignment and its actual completion date are dependent upon a number of factors, many of which may be beyond our control.", false],
  ["The project work plan and the schedule do not take into consideration the following:", false],
  ["Delays in the time taken by you or other entities involved in the assignment, to provide us with the necessary and complete information;", true],
  ["Additional time taken by you or any other entity involved, to review and approve the draft deliverables beyond the indicated time; and", true],
  ["Time lost due to the provisions of incomplete and/or incorrect information and delay due to any force majeure events like covid, wars etc.", true],
  ["Any delays in these activities will have an impact on the assignment completion, for which we will not take any responsibility. We shall, however, make our best endeavors to be on target with the agreed work plans.", false],
];

// 13-14. professional fees
export const FEES_TITLE = "Professional Fees";
export const FEES_INTRO =
  "Our professional fees for the services are computed based on the scope of services, degree of responsibility and skill involved, our estimate of the time required, the deliverables to be given under the Assignment, and the level of experience required of the staff concerned. This considers the time necessarily spent on the Assignment by our Partners, Directors, Managers, Senior & Junior Consultants, and their sub-ordinate staff. Further, in view to maintain our relationship with your esteemed organization, we are pleased to offer the services at a discount.";
export const FEE_HEADERS: [string, string, string] = ["Corporate Tax Services", "Proposed Fee (AED)", "Payment Terms"];
/** Other proposals: "VAT Services", "Tax Services"; Corporate Tax gives the approved heading. */
export const feeHeaders = (taxLabel: string): [string, string, string] => [`${taxLabel} Services`, FEE_HEADERS[1], FEE_HEADERS[2]];
export const vatRow = (rate: string) => `VAT @ ${rate}`;
export const totalRow = (rate: string) => `TOTAL (Including VAT ${rate})`;
export const TERMS = [
  "Our fees are exclusive of out-of-pocket expenses which (if any) may be required to be incurred in relation to the Assignment. These expenses, if incurred, will be charged to you at actual cost and are capped at 10% of total fees.",
  "Our fees are exclusive of any applicable taxes such as VAT, duties, or any other levies. Further, where the Client is obliged to make any deduction or withholding on account of any tax of any nature, the fee payable shall be grossed up to the extent necessary to ensure that, after such deduction or withholding, the amount otherwise payable to us remains unchanged.",
  "Our billings are payable immediately from the submission date. Work will not normally be started until receipt of the mobilization advance which will be treated as confirmation of the assignment. Unless this condition is fulfilled, we must reserve the right to modify the completion date of the assignment as indicated in the proposal.",
  "If there is a material change in the scope of work outlined in the proposal, we will agree with you in writing, before the commencement of the additional work, regarding the additional or alternative-fee arrangement.",
  "In the event of our appointment being terminated for whatever cause, we reserve the right to charge for the work carried out (even if incomplete) based on the time spent by our team or any subsequently agreed variations to the terms of our appointment.",
  "Our draft report will be reviewed within two weeks. If no feedback is obtained from the Client, the report will be considered approved, and the final invoice will be payable. Future changes or any additional tasks be required from us after the submission of the report will be considered as a new service request and will be billed separately.",
  "If printed copies of the financial statements are required, we will provide up to a maximum of two (2) copies. Any additional copies requested will be charged separately.",
  "While the reports (draft & final) will be in English language only, in case you require translation into any other language, it would be charged to you on an actual cost after seeking your prior approval for translation.",
] as const;

/** The document's own title (file properties). */
export const documentTitle = (client: string) => `Proposal for Tax Related Services – ${client}`;

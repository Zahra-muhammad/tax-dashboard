const pptxgen = require("pptxgenjs");
const React = require("react");
const RDS = require("react-dom/server");
const sharp = require("sharp");
const fa = require("react-icons/fa6");
const { applyTheme } = require("/mnt/skills/public/pptx/scripts/apply_theme.js");

const THEME = {
  name: "FinApt Proposal",
  headFontFace: "Poppins",
  bodyFontFace: "Poppins",
  colors: {
    dk1: "1B2433", lt1: "FFFFFF", dk2: "0B2545", lt2: "F3F6FA",
    accent1: "0057A8", accent2: "2F80ED", accent3: "9CC9F5", accent4: "6B7A90",
    accent5: "E6EEF8", accent6: "8AA0B8", hlink: "0057A8", folHlink: "6B7A90",
  },
};
const HEX = { navy: "0B2545", blue: "0057A8", bright: "2F80ED", sky: "9CC9F5", slate: "6B7A90", tint: "E6EEF8", light: "F3F6FA", ink: "1B2433" };

async function icon(Comp, color, size = 256) {
  const svg = RDS.renderToStaticMarkup(React.createElement(Comp, { color: "#" + color, size: String(size) }));
  const buf = await sharp(Buffer.from(svg)).png().toBuffer();
  return "image/png;base64," + buf.toString("base64");
}

(async () => {
  const pres = new pptxgen();
  pres.layout = "LAYOUT_WIDE"; // 13.333 x 7.5
  pres.theme = { headFontFace: THEME.headFontFace, bodyFontFace: THEME.bodyFontFace };
  pres.title = "Proposal for Tax Related Services – ABC LLC";
  pres.company = "FinApt Group";
  const C = pres.SchemeColor;
  const sh = () => undefined;
  const W = 13.333, L = 0.75, R = 12.58, CW = R - L, TOP = 1.6, BOT = 6.6;

  const footer = [
    { text: { text: "Strictly Private and Confidential", options: { x: L, y: 6.95, w: 4, h: 0.3, fontSize: 9, color: C.accent4, margin: 0, valign: "middle" } } },
    { text: { text: "Proposal for Corporate Tax Related Services", options: { x: (W - 4) / 2, y: 6.95, w: 4, h: 0.3, fontSize: 9, color: C.accent4, align: "center", margin: 0, valign: "middle" } } },
  ];

  // ---------- layouts ----------
  pres.defineSlideMaster({
    title: "COVER", background: { path: "assets/bg_cover.jpg" },
    objects: [{ image: { path: "assets/finapt-wordmark-white.png", x: L, y: 0.6, w: 2.7, h: 0.705 } }],
  });
  pres.defineSlideMaster({
    title: "DIVIDER", background: { path: "assets/bg_cover.jpg" },
    objects: [
      { image: { path: "assets/finapt-wordmark-white.png", x: R - 2.1, y: 0.6, w: 2.1, h: 0.548 } },
      { placeholder: { options: { name: "num", type: "body", x: L, y: 2.0, w: 4, h: 1.6, fontSize: 96, bold: false, color: C.accent3, margin: 0, align: "left" }, text: "01" } },
      { placeholder: { options: { name: "title", type: "title", x: L, y: 3.6, w: 10, h: 1.2, fontSize: 54, bold: false, color: C.background1, margin: 0, valign: "top", align: "left" }, text: "Section" } },
    ],
  });
  pres.defineSlideMaster({
    title: "CONTENT", background: { path: "assets/bg_light_f.jpg" },
    margin: [0.5, 0.6, 0.6, 0.6],
    objects: [
      { image: { path: "assets/finapt-f-logo.png", x: R - 0.38, y: 0.55, w: 0.38, h: 0.711 } },
      ...footer,
      { placeholder: { options: { name: "title", type: "title", x: L, y: 0.53, w: 10.5, h: 0.75, fontSize: 36, bold: false, color: C.text2, margin: 0, valign: "middle", align: "left" }, text: "Title" } },
    ],
    slideNumber: { x: R - 0.5, y: 6.95, w: 0.5, h: 0.3, margin: 0, valign: "middle", fontSize: 9, color: C.accent4, align: "right" },
  });
  pres.defineSlideMaster({
    title: "LETTER", background: { path: "assets/bg_light_f.jpg" },
    objects: [
      { image: { path: "assets/finapt-f-logo.png", x: R - 0.38, y: 0.55, w: 0.38, h: 0.711 } },
      ...footer,
    ],
    slideNumber: { x: R - 0.5, y: 6.95, w: 0.5, h: 0.3, margin: 0, valign: "middle", fontSize: 9, color: C.accent4, align: "right" },
  });

  const ic = {
    building: await icon(fa.FaBuilding, HEX.blue), check: await icon(fa.FaCircleCheck, HEX.blue),
    file: await icon(fa.FaFileLines, HEX.blue), stamp: await icon(fa.FaStamp, HEX.blue), scale: await icon(fa.FaScaleBalanced, HEX.blue),
    clock: await icon(fa.FaClock, "FFFFFF"), info: await icon(fa.FaCircleInfo, HEX.blue),
  };

  // ---------- 1. cover ----------
  pres.addSection({ title: "Cover" });
  let s = pres.addSlide({ masterName: "COVER", sectionTitle: "Cover" });
  s.addText("PROPOSAL FOR TAX RELATED SERVICES", { x: L, y: 2.6, w: 7.6, h: 1.8, fontSize: 52, bold: false, color: C.background1, margin: 0, valign: "top", isTextBox: true });
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: L, y: 5.45, w: 6.4, h: 1.15, fill: { color: "FFFFFF", transparency: 86 }, line: { color: "FFFFFF", transparency: 60, width: 0.75 }, rectRadius: 0.12, objectName: "cover-card" });
  s.addText([
    { text: "Submitted To: ", options: { fontSize: 20, color: C.accent3 } },
    { text: "ABC LLC", options: { fontSize: 20, bold: true, color: C.background1 } },
  ], { x: L + 0.3, y: 5.45, w: 3.5, h: 1.15, margin: 0, valign: "middle", isTextBox: true });
  s.addText([
        { text: "December 2026", options: { fontSize: 20, color: C.background1 } },
  ], { x: L + 3.9, y: 5.45, w: 2.3, h: 1.15, margin: 0, valign: "middle", isTextBox: true });

  // ---------- 2-3. cover letter ----------
  pres.addSection({ title: "Cover letter" });
  s = pres.addSlide({ masterName: "LETTER", sectionTitle: "Cover letter" });
  s.addText([
    { text: "FinApt/Tax/2612/0082", options: { breakLine: true } },
    { text: "The Management", options: { bold: true, breakLine: true } },
    { text: "ABC LLC, UAE" },
  ], { x: L, y: 0.55, w: 6, h: 0.85, fontSize: 12, color: C.text1, margin: 0, valign: "top", isTextBox: true });
  s.addText("Dec 24, 2026", { x: 11.6 - 2.9, y: 0.55, w: 2.9, h: 0.3, fontSize: 12, color: C.text1, align: "right", margin: 0, isTextBox: true });
  s.addText([{ text: "Subject:  ", options: { bold: true, color: C.accent1 } }, { text: "Proposal for Tax Related Services", options: { bold: true, color: C.text2 } }],
    { x: L, y: TOP, w: 11.6 - L, h: 0.45, fontSize: 14, margin: 0, valign: "middle", isTextBox: true });
  const p1 = "We would like to thank ABC LLC (“the Client”) for inviting us to provide a proposal to undertake CIT filing services. We are excited about the opportunity to partner with you and believe that we offer a unique combination of skills and experience that will serve you well. As you review our proposal, we would like to take the opportunity to highlight some of the factors we feel will provide you with value in selecting FinApt Group (\"FinApt\") as your panel's advisor.";
  const p2 = "We appreciate the opportunity to submit our proposal in connection with providing the aforementioned services (“Assignment”) for your consideration. We understand that the management of the company is looking for Tax-related Services. Given our firm's vast experience in fulfilling such engagements, we are pleased to submit our proposal. We look forward to taking this assignment and carrying it out well in time as practically possible for a mutually productive and long-lasting relationship.";
  const p3 = "We would like to apprise you that FinApt offers a comprehensive range of auditing and financial consultancy services carefully structured to cater to specific needs. With clients across the MENA region, our professionals have an in-depth knowledge of country-specific legislative and regulatory requirements. What makes us stand out is our professionalism and due diligence. We are confident that our rich experience within the region in providing exceptional professional services to our clients will result in valuable and cost-effective service for your assignment under consideration.";
  s.addText([
    { text: "Dear Sir,", options: { breakLine: true } },
    { text: p1, options: { breakLine: true } },
    { text: p2, options: { breakLine: true } },
    { text: p3 },
  ], { x: L, y: TOP + 0.65, w: 11.6 - L, h: BOT - TOP - 0.65, fontSize: 12, color: C.text1, margin: 0, valign: "top", paraSpaceAfter: 9, lineSpacingMultiple: 1.08, isTextBox: true });

  s = pres.addSlide({ masterName: "LETTER", sectionTitle: "Cover letter" });
  s.addText([
    { text: "We look forward to your valued confirmation as we consider it a privilege to be professionally associated with you and your organization.", options: { breakLine: true } },
    { text: "We assure you of our best services", options: { breakLine: true } },
    { text: "Yours faithfully" },
  ], { x: L, y: TOP, w: 11.6 - L, h: 1.4, fontSize: 13, color: C.text1, margin: 0, valign: "top", paraSpaceAfter: 12, isTextBox: true });
  s.addText([
    { text: "Partner Name", options: { bold: true, color: C.text2, breakLine: true } },
    { text: "Partner – FinApt Group" },
  ], { x: L, y: TOP + 1.5, w: 6, h: 0.6, fontSize: 13, color: C.text1, margin: 0, valign: "top", isTextBox: true });
  s.addText([
    { text: "We confirm the engagement. (the Client)", options: { breakLine: true } },
    { text: "ABC LLC, UAE", options: { bold: true, color: C.text2, breakLine: true } },
    { text: "Authorized Signatory", options: { bold: true, color: C.text2 } },
  ], { x: L, y: TOP + 3.0, w: 6, h: 1.0, fontSize: 13, color: C.text1, margin: 0, valign: "top", paraSpaceAfter: 4, isTextBox: true });

  // ---------- 4. contents ----------
  pres.addSection({ title: "Contents" });
  s = pres.addSlide({ masterName: "LETTER", sectionTitle: "Contents" });
  s.addImage({ path: "assets/bg_panel.jpg", x: 0, y: 0, w: 4.4, h: 7.5, objectName: "contents-panel" });
  s.addImage({ path: "assets/finapt-wordmark-white.png", x: L, y: 0.6, w: 2.0, h: 0.522 });
  s.addText("TABLE OF CONTENT", { x: L, y: 1.6, w: 3.3, h: 1.4, fontSize: 34, bold: false, color: C.background1, margin: 0, isTextBox: true });
  const toc = [["1", "Your Requirements", "5"], ["2", "Proposed Methodology", "7"], ["3", "Project Timeline", "10"], ["4", "Professional Fees", "12"], ["5", "Our Team", "15"], ["6", "Annexures", "22"]];
  const subs = [["Annexures 1: Direct Tax Credentials", "23"], ["Annexures 2: About FinApt", "25"], ["Annexures 3: Our Services", "29"], ["Annexures 4: Terms and Conditions", "37"]];
  let y = 1.68;
  toc.forEach(([n, t, p]) => {
    s.addShape(pres.shapes.OVAL, { x: 5.15, y: y + 0.06, w: 0.42, h: 0.42, fill: { color: C.accent5 }, line: { color: C.accent5 }, objectName: "toc-dot-" + n });
    s.addText(n, { x: 5.15, y: y + 0.06, w: 0.42, h: 0.42, fontSize: 14, bold: true, color: C.accent1, align: "center", valign: "middle", margin: 0, isTextBox: true });
    s.addText(t, { x: 5.85, y, w: 5.2, h: 0.54, fontSize: 17, bold: true, color: C.text2, valign: "middle", margin: 0, isTextBox: true });
    s.addText(p, { x: R - 0.8, y, w: 0.8, h: 0.54, fontSize: 15, color: C.accent4, align: "right", valign: "middle", margin: 0, isTextBox: true });
    s.addShape(pres.shapes.LINE, { x: 5.15, y: y + 0.57, w: R - 5.15, h: 0, line: { color: C.accent5, width: 0.75 }, objectName: "toc-rule-" + n });
    y += 0.58;
  });
  subs.forEach(([t, p]) => {
    s.addText(t, { x: 5.85, y: y + 0.08, w: 5.2, h: 0.34, fontSize: 13, color: C.text1, valign: "middle", margin: 0, isTextBox: true });
    s.addText(p, { x: R - 0.8, y: y + 0.08, w: 0.8, h: 0.34, fontSize: 13, color: C.accent4, align: "right", valign: "middle", margin: 0, isTextBox: true });
    y += 0.34;
  });

  const divider = (num, title, sec) => {
    pres.addSection({ title: sec });
    const d = pres.addSlide({ masterName: "DIVIDER", sectionTitle: sec });
    d.addText(num, { placeholder: "num" });
    d.addText(title, { placeholder: "title" });
  };

  // ---------- 5-6. requirements ----------
  divider("01", "Your Requirements", "Your Requirements");
  s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Your Requirements" });
  s.addText("Your Requirements", { placeholder: "title" });
  const card = (x, w, iconData, head, items, h = BOT - TOP) => {
    s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x, y: TOP, w, h, fill: { color: "FFFFFF", transparency: 30 }, line: { color: "FFFFFF", transparency: 100 }, shadow: sh(), rectRadius: 0.16, objectName: "card-" + head });
    s.addShape(pres.shapes.OVAL, { x: x + 0.35, y: TOP + 0.35, w: 0.6, h: 0.6, fill: { color: C.accent5 }, line: { color: C.accent5 }, objectName: "icon-bg-" + head });
    s.addImage({ data: iconData, x: x + 0.5, y: TOP + 0.5, w: 0.3, h: 0.3 });
    s.addText(head, { x: x + 1.15, y: TOP + 0.3, w: w - 1.5, h: 0.7, fontSize: 18, bold: true, color: C.text2, valign: "middle", margin: 0, isTextBox: true });
    s.addText(items.map((t, i) => ({ text: t, options: { bullet: { indent: 16 }, breakLine: i < items.length - 1 } })),
      { x: x + 0.35, y: TOP + 1.25, w: w - 0.7, h: h - 1.55, fontSize: 14, color: C.text1, margin: 0, valign: "top", paraSpaceAfter: 10, isTextBox: true });
  };
  card(L, (CW - 0.3) / 2, ic.building, "Our understanding of the engagement", [
    "ABC LLC (the Company) was registered in Dubai Development Authority with the license number XXXXX.",
    "The Company is primarily engaged in the business of Software Consultancy, Customer Service, Developer, Solution Provider and Support Service Provider.",
    "From a corporate tax filing perspective, the client requires assistance with the submission of the corporate tax return, for tax year 2026 on the Emara Tax portal.",
  ]);
  card(L + (CW - 0.3) / 2 + 0.3, (CW - 0.3) / 2, ic.check, "Our proposed solution", [
    "Based on our understanding of the Client’s requirements, the Company requires corporate tax Return submission for the 2026 tax year in accordance with applicable corporate tax laws and regulations, including Federal Decree Law No. 47 of 2022.",
    "We will assist management with the filing of the corporate tax return on the Emara Tax portal for the 2026 tax year.",
    "A memorandum will be prepared to document our proposed scope, anticipated conclusions, and the required corporate tax disclosures.",
  ]);

  // ---------- 7-9. methodology ----------
  divider("02", "Proposed Methodology", "Proposed Methodology");
  s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Proposed Methodology" });
  s.addText("Completion & Filing", { placeholder: "title" });
  s.addText("We will assist with the filing and submission of the Corporate Tax Return through the Emara Tax Portal, based on the information and tax computation provided by the client. The return will be reviewed for completeness prior to submission.",
    { x: L, y: TOP, w: CW, h: 0.55, fontSize: 12.5, color: C.text1, margin: 0, valign: "top", isTextBox: true });
  s.addText("Key activities during this phase include:", { x: L, y: TOP + 0.7, w: 6, h: 0.3, fontSize: 12.5, color: C.text1, margin: 0, isTextBox: true });
  s.addText("Scope of Work", { x: L, y: TOP + 1.0, w: 4, h: 0.3, fontSize: 13, bold: true, color: C.accent1, margin: 0, isTextBox: true });
  const steps = [
    "Reviewing the information and tax computation provided by the client for the purpose of Corporate Tax Return filing.",
    "Completing the required fields and information in the Corporate Tax Return based on the details provided by the client.",
    "Reviewing the Corporate Tax Return for completeness and consistency prior to submission.",
    "Filing and submitting the Corporate Tax Return through the Emara Tax Portal.",
    "Providing confirmation of the Corporate Tax Return submission to the client.",
  ];
  const sg = 0.2, sw = (CW - 4 * sg) / 5;
  steps.forEach((t, i) => {
    const x = L + i * (sw + sg);
    s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x, y: TOP + 1.35, w: sw, h: 1.8, fill: { color: i === 3 ? C.accent1 : "FFFFFF" }, line: { color: i === 3 ? C.accent1 : "FFFFFF", width: 0.75 }, shadow: sh(), rectRadius: 0.14, objectName: "step-" + (i + 1) });
    s.addText(String(i + 1).padStart(2, "0"), { x: x + 0.2, y: TOP + 1.5, w: 1, h: 0.42, fontSize: 22, bold: true, color: i === 3 ? C.background1 : C.accent1, margin: 0, isTextBox: true });
    s.addText(t, { x: x + 0.2, y: TOP + 1.95, w: sw - 0.4, h: 1.15, fontSize: 10.5, color: i === 3 ? C.background1 : C.text1, margin: 0, valign: "top", isTextBox: true });
  });
  s.addText("Key activities during this phase include:", { x: L, y: TOP + 3.4, w: 6, h: 0.3, fontSize: 12.5, color: C.text1, margin: 0, isTextBox: true });
  s.addText("Deliverables", { x: L, y: TOP + 3.7, w: 4, h: 0.3, fontSize: 13, bold: true, color: C.accent1, margin: 0, isTextBox: true });
  const dels = [[ic.scale, "Key Corporate Tax implications and regulatory considerations"], [ic.file, "Corporate Tax return (prepared for submission on the Federal Tax Authority Portal)."], [ic.stamp, "Sharing the Corporate Tax filing acknowledgement with the client upon successful submission of the return."]];
  dels.forEach(([im, t], i) => {
    const dw = (CW - 2 * sg) / 3, x = L + i * (dw + sg);
    s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x, y: TOP + 4.05, w: dw, h: BOT - TOP - 4.05, fill: { color: "FFFFFF", transparency: 30 }, line: { color: "FFFFFF", transparency: 100 }, shadow: sh(), rectRadius: 0.14, objectName: "deliverable-" + (i + 1) });
    s.addShape(pres.shapes.OVAL, { x: x + 0.25, y: TOP + 4.225, w: 0.6, h: 0.6, fill: { color: C.accent5 }, line: { color: C.accent5 }, objectName: "del-icon-bg-" + (i + 1) });
    s.addImage({ data: im, x: x + 0.4, y: TOP + 4.375, w: 0.3, h: 0.3 });
    s.addText(t, { x: x + 1.05, y: TOP + 4.1, w: dw - 1.25, h: 0.85, fontSize: 10.5, color: C.text1, margin: 0, valign: "middle", isTextBox: true });
  });

  s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Proposed Methodology" });
  s.addText("Assumptions and Limitations", { placeholder: "title" });
  const ass = [
    "Our scope of work and approach will be limited to the corporate tax related services as described in this proposal. The scope includes up to two iterations or follow-up discussions.",
    "VAT is not included in the scope for this engagement.",
    "Our work will be based primarily on information, documents, and explanations provided by the management and personnel of the Company. We will rely on the completeness and accuracy of such information and will not independently verify all information provided. FinApt shall not be held responsible for any consequences arising from inaccurate or incomplete information provided.",
    "The Client shall be responsible for providing timely access to tax records, supporting documents, and relevant information, and for facilitating discussions with management and personnel as required during the corporate tax computation process.",
    "Our corporate tax return submission will be based on the UAE Corporate Tax Law available at the time of filing. Any subsequent changes in legislation, interpretation, or regulatory practice will fall outside the scope of this engagement.",
    "We assume that all information and documentation provided will be in English. This proposal does not include any translation services, and any translation requirements will be treated as out of scope unless otherwise agreed.",
    "The engagement does not include representation before the Federal Tax Authority or any tax authority audits, disputes, or reassessments unless explicitly agreed in writing.",
  ];
  const col = (items, x0, start) => { const x = x0; return s.addText(items.map((t, i) => ({ text: t, options: { bullet: { type: "number", numberStartAt: start }, breakLine: i < items.length - 1 } })),
    { x, y: TOP, w: (CW - 0.5) / 2, h: BOT - TOP, fontSize: 13, color: C.text1, margin: 0, valign: "top", paraSpaceAfter: 11, isTextBox: true }); };
  col(ass.slice(0, 4), L, 1);
  col(ass.slice(4), L + (CW - 0.5) / 2 + 0.5, 5);

  // ---------- 10-11. timeline ----------
  divider("03", "Project Timeline", "Project Timeline");
  s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Project Timeline" });
  s.addText("Project Timeline", { placeholder: "title" });
  s.addText("We set out below our indicative timeline for this engagement. We expect to complete the assignment within 8 - 10 days from when we receive all the requisite information from the Client. The tentative schedule for the delivery of the assignment is as under:",
    { x: L, y: TOP, w: CW, h: 0.6, fontSize: 12.5, color: C.text1, margin: 0, valign: "top", isTextBox: true });
  // gantt (in a card, same style and padding as the note card)
  const P = 0.45, gy = TOP + 0.8, gh = 1.9;
  const gx = L + P + 3.05, gw = R - P - gx;
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: L, y: gy, w: CW, h: gh, fill: { color: "FFFFFF", transparency: 30 }, line: { color: "FFFFFF", transparency: 100 }, rectRadius: 0.14, objectName: "gantt-card" });
  const colsT = ["2 – 4", "4 – 8", "8 - 10"];
  s.addText("Project Schedule – Working Days", { x: L + P, y: gy + 0.2, w: 3.0, h: 0.34, fontSize: 12, bold: true, color: C.accent4, valign: "middle", margin: 0, isTextBox: true });
  colsT.forEach((t, i) => s.addText(t, { x: gx + i * gw / 3, y: gy + 0.2, w: gw / 3, h: 0.34, fontSize: 12, bold: true, color: C.accent4, align: "center", valign: "middle", margin: 0, isTextBox: true }));
  const acts = [["Computation Review", 0, 1, C.accent3], ["Return Review on Portal", 1, 1, C.accent2], ["Filing of CT Return", 2, 1, C.accent1]];
  acts.forEach(([t, start, len, color], r) => {
    const yy = gy + 0.62 + r * 0.4;
    s.addShape(pres.shapes.LINE, { x: L + P, y: yy, w: CW - 2 * P, h: 0, line: { color: C.accent3, width: 0.75 }, objectName: "gantt-rule-" + r });
    s.addText(t, { x: L + P, y: yy, w: 2.9, h: 0.4, fontSize: 13, bold: true, color: C.text2, valign: "middle", margin: 0, isTextBox: true });
    s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: gx + start * gw / 3 + (start ? 0.08 : 0), y: yy + 0.1, w: len * gw / 3 - (start === 2 ? 0.08 : 0.16) + (start ? 0 : 0.08), h: 0.2, fill: { color }, line: { color }, rectRadius: 0.1, objectName: "gantt-bar-" + r });
  });
  // notes
  const ny = gy + gh + 0.2;
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: L, y: ny, w: CW, h: BOT - ny, fill: { color: "FFFFFF", transparency: 30 }, line: { color: "FFFFFF", transparency: 100 }, rectRadius: 0.14, objectName: "timeline-notes" });
  s.addImage({ data: ic.info, x: L + P, y: ny + 0.23, w: 0.28, h: 0.28 });
  s.addText("Note:-", { x: L + P + 0.4, y: ny + 0.2, w: 3, h: 0.34, fontSize: 13, bold: true, color: C.text2, margin: 0, valign: "middle", isTextBox: true });
  s.addText([
    { text: "The actual time spent on the Assignment and its actual completion date are dependent upon a number of factors, many of which may be beyond our control.", options: { breakLine: true } },
    { text: "The project work plan and the schedule do not take into consideration the following:", options: { breakLine: true } },
    { text: "Delays in the time taken by you or other entities involved in the assignment, to provide us with the necessary and complete information;", options: { bullet: { indent: 12 }, indentLevel: 1, breakLine: true } },
    { text: "Additional time taken by you or any other entity involved, to review and approve the draft deliverables beyond the indicated time; and", options: { bullet: { indent: 12 }, indentLevel: 1, breakLine: true } },
    { text: "Time lost due to the provisions of incomplete and/or incorrect information and delay due to any force majeure events like covid, wars etc.", options: { bullet: { indent: 12 }, indentLevel: 1, breakLine: true } },
    { text: "Any delays in these activities will have an impact on the assignment completion, for which we will not take any responsibility. We shall, however, make our best endeavors to be on target with the agreed work plans." },
  ], { x: L + P, y: ny + 0.65, w: CW - 2 * P, h: BOT - ny - 0.8, fontSize: 10, color: C.text1, margin: 0, valign: "top", paraSpaceAfter: 2, isTextBox: true });

  // ---------- 12-14. fees ----------
  divider("04", "Professional Fees", "Professional Fees");
  s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Professional Fees" });
  s.addText("Professional Fees", { placeholder: "title" });
  s.addText("Our professional fees for the services are computed based on the scope of services, degree of responsibility and skill involved, our estimate of the time required, the deliverables to be given under the Assignment, and the level of experience required of the staff concerned. This considers the time necessarily spent on the Assignment by our Partners, Directors, Managers, Senior & Junior Consultants, and their sub-ordinate staff. Further, in view to maintain our relationship with your esteemed organization, we are pleased to offer the services at a discount.",
    { x: L, y: TOP, w: CW, h: 1.7, fontSize: 13, color: C.text1, margin: 0, valign: "top", isTextBox: true });
  const hdr = (t, al) => ({ text: t, options: { bold: true, color: C.background1, fill: { color: C.accent1 }, align: al || "left" } });
  s.addTable([
    [hdr("Corporate Tax Services"), hdr("Proposed Fee (AED)", "right"), hdr("Payment Terms")],
    [{ text: "CIT Filing of ABC LLC for TY 2026" }, { text: "3,000", options: { align: "right" } }, { text: "100% advance", options: { rowspan: 3, valign: "middle" } }],
    [{ text: "VAT @ 5%" }, { text: "150", options: { align: "right" } }],
    [{ text: "TOTAL (Including VAT 5%)", options: { bold: true, fill: { color: C.accent5 } } }, { text: "3,150", options: { bold: true, align: "right", fill: { color: C.accent5 } } }],
  ], { x: L, y: TOP + 2.0, w: CW, colW: [CW / 2, CW / 4, CW / 4], rowH: 0.5, fontSize: 14, color: C.text1, fill: { color: "FFFFFF" }, valign: "middle", border: { type: "solid", pt: 0.75, color: C.accent5 }, margin: [0, 0.15, 0, 0.15] });

  s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Professional Fees" });
  s.addText("Professional Fees", { placeholder: "title" });
  const terms = [
    "Our fees are exclusive of out-of-pocket expenses which (if any) may be required to be incurred in relation to the Assignment. These expenses, if incurred, will be charged to you at actual cost and are capped at 10% of total fees.",
    "Our fees are exclusive of any applicable taxes such as VAT, duties, or any other levies. Further, where the Client is obliged to make any deduction or withholding on account of any tax of any nature, the fee payable shall be grossed up to the extent necessary to ensure that, after such deduction or withholding, the amount otherwise payable to us remains unchanged.",
    "Our billings are payable immediately from the submission date. Work will not normally be started until receipt of the mobilization advance which will be treated as confirmation of the assignment. Unless this condition is fulfilled, we must reserve the right to modify the completion date of the assignment as indicated in the proposal.",
    "If there is a material change in the scope of work outlined in the proposal, we will agree with you in writing, before the commencement of the additional work, regarding the additional or alternative-fee arrangement.",
    "In the event of our appointment being terminated for whatever cause, we reserve the right to charge for the work carried out (even if incomplete) based on the time spent by our team or any subsequently agreed variations to the terms of our appointment.",
    "Our draft report will be reviewed within two weeks. If no feedback is obtained from the Client, the report will be considered approved, and the final invoice will be payable. Future changes or any additional tasks be required from us after the submission of the report will be considered as a new service request and will be billed separately.",
    "If printed copies of the financial statements are required, we will provide up to a maximum of two (2) copies. Any additional copies requested will be charged separately.",
    "While the reports (draft & final) will be in English language only, in case you require translation into any other language, it would be charged to you on an actual cost after seeking your prior approval for translation.",
  ];
  const tcol = (items, x0, start) => { const x = x0; return s.addText(items.map((t, i) => ({ text: t, options: { bullet: { type: "number", numberStartAt: start }, breakLine: i < items.length - 1 } })),
    { x, y: TOP, w: (CW - 0.5) / 2, h: BOT - TOP, fontSize: 12, color: C.text1, margin: 0, valign: "top", paraSpaceAfter: 9, isTextBox: true }); };
  tcol(terms.slice(0, 4), L, 1);
  tcol(terms.slice(4), L + (CW - 0.5) / 2 + 0.5, 5);

  await pres.writeFile({ fileName: "CT_Filing_Proposal_ABC_LLC_redesign.pptx" });
  await applyTheme("CT_Filing_Proposal_ABC_LLC_redesign.pptx", THEME);
  console.log("written");
})();

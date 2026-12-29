# FinApt proposal design (approved, December 2026)

The approved look is in `reference/approved-design-ABC-LLC.pdf` / `.pptx`. (Those two files stay on the computer, not in Git: they show a real signatory's name. In this repo the wording file and build-reference.js say "Partner Name" instead.)
`reference/build-reference.js` is the pptxgenjs script that produced it. It is the single source of truth for every
position, size and colour. Port it; do not redesign.

## Rules
- WORDING IS FIXED. Every sentence comes from the firm's standard proposal (`reference/original-wording-ABC-LLC.md`).
  Only the fields listed under "Variable fields" change per client. Never reword, shorten, re-case or "improve" text.
- Slide size 13.333 × 7.5 in (16:9). Font: Poppins (fonts/ folder). No other font.
- No drop shadows anywhere. Cards are white at 30% transparency, no outline, corner radius 0.14–0.16 in.

## Grid (inches)
- L = 0.75 (left edge), R = 12.58 (right edge), content width CW = R − L
- TOP = 1.6 (content starts), BOT = 6.6 (content ends)
- Page title: x L, y 0.53, h 0.75, 36pt, regular weight, navy 0B2545, left aligned
- Small F logo: x R − 0.38, y 0.55, w 0.38, h 0.711
- Footer y 6.95, h 0.3, 9pt, 6B7A90, middle aligned: "Strictly Private and Confidential" at L,
  "Proposal for Corporate Tax Related Services" centred on the page, page number right-aligned ending at R
- Gaps between cards: 0.2 (in rows of cards) / 0.3 (two big cards) / 0.5 (between two text columns)
- Inside cards: 0.3–0.45 padding; text inside a card shares one left edge with that card's icon/heading

## Colours
navy 0B2545 · text 1B2433 · blue 0057A8 · bright blue 2F80ED · sky 9CC9F5 · slate 6B7A90 · tint E6EEF8 · light F3F6FA

## Backgrounds
- Cover + section dividers: assets/bg_cover.jpg (full bleed)
- All other pages: assets/bg_light_f.jpg (full bleed)
- Contents page: assets/bg_panel.jpg as a 4.4 in wide left panel

## Page list (14)
1 Cover · 2 Letter · 3 Letter close + signatures · 4 Table of content · 5 Divider 01 · 6 Your Requirements ·
7 Divider 02 · 8 Completion & Filing · 9 Assumptions and Limitations · 10 Divider 03 · 11 Project Timeline ·
12 Divider 04 · 13 Professional Fees (intro + table) · 14 Professional Fees (8 terms)

## Approved differences from the wording file (agreed 29 Dec 2026)
The approved design differs from `reference/original-wording-ABC-LLC.md` in exactly two ways. Both follow the approved
design (`build-reference.js` / the approved PDF); nothing else may differ.
1. Heading capitals. These headings are written as in `build-reference.js`, not in the wording file's capitals:
   "Your Requirements" (divider + page title), "Our understanding of the engagement", "Our proposed solution",
   "Proposed Methodology" (divider), "Completion & Filing", "Assumptions and Limitations",
   "Project Timeline" (divider + page title), "Professional Fees" (divider + both page titles).
   Only their capitals differ; every other sentence matches the wording file exactly, capitals included.
2. Contents page. No header row: the wording file's "Section | Section Description | Page" row is left out.
   The six sections, the four Annexures lines and all their page numbers are as in the wording file.

## Variable fields (everything else is fixed text)
client name ("ABC LLC") · reference no ("FinApt/Tax/2612/0082") · letter date ("Dec 24, 2026") ·
cover month ("December 2026") · free-zone/authority + licence no ("Dubai Development Authority", "XXXXX") ·
business activities sentence · tax year ("2026", "TY 2026") · fee lines (service, AED amount, VAT 5%, total) ·
payment terms ("100% advance") · timeline days ("8 - 10") and the 3 Gantt rows · signatory name/title ("Partner Name", "Partner – FinApt Group")

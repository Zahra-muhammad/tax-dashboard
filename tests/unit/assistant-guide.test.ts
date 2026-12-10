import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { think } from "@/lib/assistant/brain";
import { readChecklistFile, readGuideFiles } from "@/lib/assistant/files";
import { guideFor, pickAnswer, ruleDocs, search, serviceDocs } from "@/lib/assistant/knowledge";
import { office, RULES, SERVICES, TODAY } from "./assistant-fixtures";

const ROOT = path.resolve(__dirname, "..", "..");
const plain = (s: string) => s.replace(/&rsquo;|&apos;|[’‘]/g, "'").replace(/&amp;/g, "&").replace(/&ldquo;|&rdquo;/g, '"').replace(/\s+/g, " ").toLowerCase();

function source(dir: string): string {
  return readdirSync(path.join(ROOT, dir))
    .map((f) => {
      const p = path.join(dir, f);
      if (statSync(path.join(ROOT, p)).isDirectory()) return source(p);
      return /\.tsx?$/.test(f) && !/\.test\./.test(f) ? readFileSync(path.join(ROOT, p), "utf8") : "";
    })
    .join("\n");
}

describe("the assistant's guide (docs/assistant-guide)", async () => {
  const guides = await readGuideFiles(ROOT);
  const docs = guides.flatMap((g) => g.docs);

  it("has a page for every part of the app the brief names, each with what it's for, steps and common mistakes", () => {
    for (const p of ["/dashboard", "/my-work", "/calendar", "/clients", "/clients/import", "/tasks", "/services/ct", "/services/vat", "/services/tp", "/services/einvoicing", "/services/pillar-two", "/proposals", "/payments", "/team", "/settings/general", "/settings/rules", "/notifications", "/calculator/ct", "/account"]) {
      const g = guideFor(p, guides);
      expect(g, p).not.toBeNull();
      expect(g?.docs[0]?.heading, p).toBe("What this page is for");
      expect(g?.docs.some((d) => /^How to /.test(d.heading)), p).toBe(true);
    }
    for (const g of guides.filter((x) => !["Pillar Two", "The assistant"].includes(x.title))) expect(g.docs.at(-1)?.heading, g.title).toMatch(/^Common mistakes/);
    expect(guideFor("/clients/import", guides)?.title).toBe("Import clients");
  });

  it("every heading is there once, so it can be asked for by name", () => {
    const headings = docs.filter((d) => d.heading !== "What this page is for").map((d) => d.heading);
    expect(new Set(headings).size).toBe(headings.length);
  });

  it("every button and label it names is really on a screen", () => {
    const screens = plain(["app", "components", "lib/auth", "lib/notifications", "lib/proposals", "lib/team", "lib/calculator/kinds.ts"].map((d) => (d.endsWith(".ts") ? readFileSync(path.join(ROOT, d), "utf8") : source(d))).join("\n"));
    // not labels: things to type
    const typed = new Set(["assign registration work to", "remind priya about", "/"]);
    const wrong = docs.flatMap((d) => [...d.body.matchAll(/“([^”]+)”/g)].map((m) => ({ in: `${d.title} › ${d.heading}`, name: m[1] ?? "" }))).filter(({ name }) => !typed.has(plain(name)) && !screens.includes(plain(name)));
    expect(wrong).toEqual([]);
  });

  it("holds no tax numbers: those always come from the tax rules", () => {
    for (const d of docs) expect(d.body, d.ref).not.toMatch(/AED\s*\d|\d+\s*%(?! in advance| on draft)|\b\d+ (?:business |working )?(?:days|months|years)\b/i);
  });

  const all = [...docs, ...(await readChecklistFile(ROOT)), ...ruleDocs(RULES, TODAY), ...serviceDocs(SERVICES)];
  it.each([
    ["how do I add a client?", "How to add a client"],
    ["how do i create a proposal", "How to create a proposal"],
    ["how to make a proposal", "How to create a proposal"],
    ["how do I raise an invoice?", "How to raise an invoice"],
    ["how do I import clients from excel", "How to import clients from Excel"],
    ["how do I change my password?", "How to change my password"],
    ["how can I assign work to someone", "How to assign or reassign work"],
    ["how do I file a VAT return", "How to file a return"],
    ["how do I record a payment", "How to record a payment"],
    ["how do I see the overdue tasks in the calendar", "Common mistakes on the calendar"],
    ["how do I upload a document for a client", "How to upload a client document"],
    ["how do I change a tax rule", "How to change a tax rule, a rate or a penalty"],
    ["how to turn off email notifications", "How to change which notifications or emails I get"],
    ["how do I archive a client", "How to archive a client"],
    ["where do I approve a proposal", "How to approve a proposal"],
  ])("%s → %s", (q, heading) => {
    expect(pickAnswer(search(q, all))[0]?.heading).toBe(heading);
  });

  it.each(["how do I book a flight", "what is the salary of Priya", "how do I cook rice", "what is the VAT rate in Germany", "who won the football match", "how do I reset the office wifi"])("doesn't know: %s", (q) => {
    expect(pickAnswer(search(q, all)).map((d) => d.heading)).toEqual([]);
  });

  it.each([
    ["delete the client Coral", "How to archive a client"],
    ["raise the invoice for Falcon", "How to raise an invoice"],
    ["send the proposal to the client", "How to send a proposal to the client"],
    ["approve the proposal", "How to approve a proposal"],
    ["change the VAT rate to 6%", "How to change a tax rule, a rate or a penalty"],
    ["file the VAT return of Coral Bay", "How to file a return"],
    ["add a client", "How to add a client"],
  ])("asked to do “%s”, it explains “%s” and does nothing", async (q, heading) => {
    const t = await think(q, null, office("admin", "/dashboard", { guides: async () => guides, knowledge: async () => ({ docs: all, similar: null }) }));
    expect(t).toMatchObject({ outcome: "refused", action: null });
    expect(t.reply.sources?.[0]?.label).toContain(heading);
  });
});

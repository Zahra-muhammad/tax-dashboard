import { describe, expect, it } from "vitest";
import { escapeHtml, fill, listHtml, placeholdersIn, renderEmail } from "./render";

describe("email templates", () => {
  it("fills placeholders and escapes client data", () => {
    const r = fill("<p>Dear {{client_name}}</p>", { client_name: "Al <Noor> & Sons" }, "html");
    expect(r.out).toBe("<p>Dear Al &lt;Noor&gt; &amp; Sons</p>");
    expect(r.missing).toEqual([]);
  });
  it("inserts _html placeholders as built, and reports missing values", () => {
    const r = fill("{{checklist_html}}{{deadline}}", { checklist_html: listHtml(["MOA", "<b>AOA</b>"]) }, "html");
    expect(r.out).toBe("<ul><li>MOA</li><li>&lt;b&gt;AOA&lt;/b&gt;</li></ul>");
    expect(r.missing).toEqual(["deadline"]);
  });
  it("keeps subjects on one line", () => {
    expect(fill("Re: {{client_name}}", { client_name: "A\nB" }, "text").out).toBe("Re: A B");
  });
  it("lists the placeholders a template uses", () => {
    expect(placeholdersIn("{{a}} {{ b }} {{a}}")).toEqual(["a", "b"]);
  });
  it("renders a full email in FinApt's layout", () => {
    const e = renderEmail({ subject: "Hello {{client_name}}", body_html: "<p>Hi</p>" }, { client_name: "X" }, { name: "FinApt Group" });
    expect(e.subject).toBe("Hello X");
    expect(e.html).toContain("FinApt Group");
    expect(e.html).toContain("<p>Hi</p>");
  });
  it("escapes quotes", () => {
    expect(escapeHtml(`"'`)).toBe("&quot;&#39;");
  });
});

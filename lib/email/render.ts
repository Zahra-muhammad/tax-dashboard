/**
 * Email templates: {{placeholders}} are filled in and every value is
 * HTML-escaped, so a client name can never inject HTML. Only placeholders
 * ending in _html (built by our own code from escaped pieces) are inserted as is.
 * Pure functions.
 */

export type TemplateVars = Record<string, string | number | null | undefined>;

export function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

const PLACEHOLDER = /\{\{\s*([a-z0-9_]+)\s*\}\}/g;

export function placeholdersIn(text: string): string[] {
  return [...new Set([...text.matchAll(PLACEHOLDER)].map((m) => m[1] as string))];
}

/** Fills placeholders. Missing values become empty and are reported. */
export function fill(text: string, vars: TemplateVars, mode: "html" | "text"): { out: string; missing: string[] } {
  const missing: string[] = [];
  const out = text.replace(PLACEHOLDER, (_all, key: string) => {
    const value = vars[key];
    if (value === null || value === undefined || value === "") {
      missing.push(key);
      return "";
    }
    const s = String(value);
    if (mode === "text") return s.replace(/[\r\n]+/g, " ");
    return key.endsWith("_html") ? s : escapeHtml(s);
  });
  return { out, missing };
}

/** A bulleted list, escaped (for {{checklist_html}}). */
export function listHtml(items: readonly string[]): string {
  if (items.length === 0) return "";
  return `<ul>${items.map((i) => `<li>${escapeHtml(i)}</li>`).join("")}</ul>`;
}

/** Wraps a body in FinApt's simple, plain email layout. */
export function emailLayout(bodyHtml: string, company: { name: string; footer?: string | null }): string {
  const footer = company.footer ? `<p style="color:#6E6E73;font-size:12px">${escapeHtml(company.footer)}</p>` : "";
  return `<!doctype html><html><body style="margin:0;background:#F6F6F4;font-family:Arial,Helvetica,sans-serif;color:#1C1C1E">
<div style="max-width:600px;margin:0 auto;padding:24px">
<div style="background:#fff;border:1px solid #ECECE8;border-radius:14px;padding:24px;font-size:14px;line-height:1.6">
<p style="font-weight:bold;margin-top:0">${escapeHtml(company.name)}</p>
${bodyHtml}
</div>${footer}</div></body></html>`;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  missing: string[];
}

export function renderEmail(
  template: { subject: string; body_html: string },
  vars: TemplateVars,
  company: { name: string; footer?: string | null },
): RenderedEmail {
  const subject = fill(template.subject, vars, "text");
  const body = fill(template.body_html, vars, "html");
  return {
    subject: subject.out.trim(),
    html: emailLayout(body.out, company),
    missing: [...new Set([...subject.missing, ...body.missing])],
  };
}

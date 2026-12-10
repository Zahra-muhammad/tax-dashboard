/**
 * The simple text an answer is written in: lines, "- " and "1. " lists, **bold** and links to
 * pages of this app. Pure. Anything else stays plain text (it is never put on the page as HTML).
 */
export type Inline = { kind: "text" | "bold"; text: string } | { kind: "link"; text: string; href: string };
export type Block = { kind: "text"; lines: Inline[][] } | { kind: "list"; numbered: boolean; start: number; items: Inline[][] };

export function inline(text: string): Inline[] {
  const out: Inline[] = [];
  let at = 0;
  for (const m of text.matchAll(/\*\*(.+?)\*\*|\[([^\]\n]+)\]\((\/(?!\/)[^)\s]*)\)/g)) {
    if (m.index > at) out.push({ kind: "text", text: text.slice(at, m.index) });
    if (m[1] !== undefined) {
      // a link inside bold is still a link
      const inside = inline(m[1]);
      out.push(...(inside.some((i) => i.kind === "link") ? inside : [{ kind: "bold" as const, text: m[1] }]));
    } else out.push({ kind: "link", text: (m[2] ?? "").replace(/\*\*/g, ""), href: m[3] ?? "/" });
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push({ kind: "text", text: text.slice(at) });
  return out;
}

export function blocks(text: string): Block[] {
  const out: Block[] = [];
  let gap = false;
  for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.replace(/^#{1,6}\s+/, "").trimEnd();
    // a line of dashes only separates
    if (!line.trim() || /^\s*([-*_])\1{2,}$/.test(line)) {
      gap = true;
      continue;
    }
    const item = /^\s*(?:[-•*]|(\d{1,2})[.)])\s+(.+)$/.exec(line);
    const last = out.at(-1);
    if (item) {
      const numbered = item[1] !== undefined;
      if (last?.kind === "list" && last.numbered === numbered) last.items.push(inline(item[2] ?? ""));
      else out.push({ kind: "list", numbered, start: Number(item[1] ?? 1), items: [inline(item[2] ?? "")] });
    } else if (last?.kind === "text" && !gap) last.lines.push(inline(line));
    else out.push({ kind: "text", lines: [inline(line)] });
    gap = false;
  }
  return out;
}

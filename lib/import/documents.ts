/**
 * Documents dropped in bulk (whole folders too): which client each file is for, and what it is.
 * Pure functions: the screens (import page, a client's Documents tab) show the result, and staff
 * can change every guess before anything is uploaded.
 */
import type { DOC_TYPES } from "../clients/schema";
import { guessDocType } from "../documents";

type DocType = (typeof DOC_TYPES)[number];

/** Words that don't tell two companies apart ("LLC", "FZ-LLC", "Est."). */
const NOT_A_NAME = new Set(["llc", "l", "c", "fze", "fzco", "fz", "ltd", "limited", "est", "plc", "inc", "co", "the", "and", "of"]);

/** "Demo Al Waha Trading L.L.C" → ["demo", "al", "waha", "trading"] */
export function nameWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/\.[a-z0-9]{2,5}$/, "")
    .split(/[^a-z0-9؀-ۿ]+/)
    .filter((w) => w !== "" && !NOT_A_NAME.has(w));
}

/** Files nobody means to upload: system files and Office's temporary copies. */
export function isJunkFile(name: string): boolean {
  return /^\.|^~\$|^(thumbs\.db|desktop\.ini)$/i.test(name);
}

export interface DocumentTarget {
  key: string;
  name: string;
  /** the trade licence's expiry, from the client's details: a dropped trade licence gets it */
  licenceExpiry?: string | null;
}

/**
 * The client a dropped file belongs to, from its path ("Documents/Demo Sunrise Bakery LLC/MOA.pdf"
 * or "Demo Sunrise Bakery - MOA.pdf"). A folder named after the client wins; otherwise the longest
 * start of a client's name found in the path. Null when nothing fits or two clients fit as well:
 * a person chooses.
 */
export function clientForPath(path: string, clients: readonly DocumentTarget[]): string | null {
  const parts = path.split(/[\\/]/);
  const folders = parts.slice(0, -1).map((p) => nameWords(p).join(" "));
  const byFolder = clients.filter((c) => {
    const words = nameWords(c.name).join(" ");
    return words !== "" && folders.includes(words);
  });
  if (byFolder.length === 1) return byFolder[0]?.key ?? null;

  const text = ` ${nameWords(parts.join(" ")).join(" ")} `;
  const scored = clients
    .map((c) => {
      const words = nameWords(c.name);
      let n = words.length;
      while (n > 0 && !text.includes(` ${words.slice(0, n).join(" ")} `)) n -= 1;
      // one shared word ("Demo", "Al") is not enough, unless it's the whole name
      return { key: c.key, n, enough: n >= Math.min(2, words.length) && n > 0 };
    })
    .filter((s) => s.enough)
    .sort((a, b) => b.n - a.n);
  const [best, next] = scored;
  return best && (!next || best.n > next.n) ? best.key : null;
}

export interface DroppedDocument {
  id: string;
  /** the name with its folders, as dropped */
  path: string;
  name: string;
  /** the client's key, or null: not chosen yet */
  client: string | null;
  type: DocType;
  expiry: string | null;
}

/** First guesses for dropped files. `clients` = null on a client's own page (they're all for it). */
export function guessDocuments(
  files: readonly { id: string; path: string; name: string }[],
  clients: readonly DocumentTarget[] | null,
  only?: DocumentTarget,
): DroppedDocument[] {
  return files
    .filter((f) => !isJunkFile(f.name))
    .map((f) => {
      const client = only ? only.key : clients ? clientForPath(f.path, clients) : null;
      const type: DocType = guessDocType(f.name) ?? "Other";
      const target = only ?? clients?.find((c) => c.key === client);
      return { id: f.id, path: f.path, name: f.name, client, type, expiry: type === "Trade License" ? (target?.licenceExpiry ?? null) : null };
    });
}

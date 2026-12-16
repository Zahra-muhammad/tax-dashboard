/**
 * Documents dropped in bulk (whole folders too): which client each file is for, and what it is.
 * Pure functions: the screens (import page, a client's Documents tab) show the result, and staff
 * can change every guess before anything is uploaded.
 */
import type { DOC_TYPES } from "../clients/schema";
import { guessDocType } from "../documents";
import type { IsoDate } from "../tax-rules/dates";
import { parseLooseDate } from "./dates";

type DocType = (typeof DOC_TYPES)[number];

/** The documents that have an expiry date (a bank statement's period end is not one). */
export const EXPIRING_TYPES: readonly DocType[] = ["Trade License", "Emirates ID", "Passport", "Lease Agreement / Ejari", "Power of Attorney"];

const MONTH = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*";
const DATE = String.raw`(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{1,2}(?:st|nd|rd|th)?\s+${MONTH},?\s+\d{4}|${MONTH}\s+\d{1,2},?\s+\d{4})`;
const EXPIRY_LABEL = new RegExp(
  String.raw`(?:date of expiry|expiry date|expiration date|expiry|expires|expiration|valid\s+(?:until|till|to|thru|through|up to)|validity|end date|ends on)\b[^0-9a-z]{0,6}(?:on\s+)?` + DATE,
  "i",
);
const RANGE = new RegExp(DATE + String.raw`\s*(?:to|until|till|–|—|-)\s*` + DATE, "i");

/** "31 October 2027", "31st Oct 2027", "2027-10-31", "31/10/2027" → 2027-10-31 (day first, UAE style). */
function readDate(text: string): IsoDate | null {
  const t = text.replace(/(\d)(?:st|nd|rd|th)\b/i, "$1").replace(/,/g, "").trim();
  const dayFirst = /^(\d{1,2})\s+([a-z]+)\s+(\d{4})$/i.exec(t);
  return parseLooseDate(dayFirst ? `${dayFirst[2]} ${dayFirst[1]}, ${dayFirst[3]}` : t);
}

/**
 * The expiry date printed on a document, from its text: the date after "Expiry date", "Expires",
 * "Valid until"…, or for a lease the end of its "… to …" term. Null when there is no such label:
 * a date with no label could be the issue date, so it is never guessed.
 */
export function expiryFromText(text: string, type: DocType): IsoDate | null {
  if (!EXPIRING_TYPES.includes(type)) return null;
  const flat = text.replace(/\s+/g, " ");
  const labelled = EXPIRY_LABEL.exec(flat);
  if (labelled?.[1]) return readDate(labelled[1]);
  if (type === "Lease Agreement / Ejari") {
    const range = RANGE.exec(flat);
    const [from, to] = [readDate(range?.[1] ?? ""), readDate(range?.[2] ?? "")];
    if (from && to && to > from) return to;
  }
  return null;
}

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
  /** where the expiry came from: the document itself, the client's details (a trade licence), or typed */
  expiryFrom: "file" | "client" | "person" | null;
  /** the expiry date printed in the file, once it has been read (null: none found, or not read) */
  fileExpiry: string | null;
}

/** The expiry a document gets when nobody typed one: the file's own date first, else the client's licence. */
function autoExpiry(type: DocType, fileExpiry: string | null, licenceExpiry: string | null): Pick<DroppedDocument, "expiry" | "expiryFrom"> {
  if (!EXPIRING_TYPES.includes(type)) return { expiry: null, expiryFrom: null };
  if (fileExpiry) return { expiry: fileExpiry, expiryFrom: "file" };
  if (type === "Trade License" && licenceExpiry) return { expiry: licenceExpiry, expiryFrom: "client" };
  return { expiry: null, expiryFrom: null };
}

/**
 * A change to a dropped document's type, client or file date. A date somebody typed is never
 * replaced; otherwise the expiry follows: the file's date first, else the client's licence.
 */
export function updateDocument(d: DroppedDocument, patch: Partial<Pick<DroppedDocument, "type" | "client" | "fileExpiry">>, licenceExpiry: string | null): DroppedDocument {
  const next = { ...d, ...patch };
  return d.expiryFrom === "person" ? next : { ...next, ...autoExpiry(next.type, next.fileExpiry, licenceExpiry) };
}

/** Somebody typed (or cleared) the expiry by hand. */
export function typedExpiry(d: DroppedDocument, expiry: string | null): DroppedDocument {
  return { ...d, expiry, expiryFrom: expiry ? "person" : null };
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
      return { id: f.id, path: f.path, name: f.name, client, type, fileExpiry: null, ...autoExpiry(type, null, target?.licenceExpiry ?? null) };
    });
}

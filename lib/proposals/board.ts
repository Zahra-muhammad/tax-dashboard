/**
 * The Proposals page, as plain data: which tab shows which proposals, in which
 * group and order, and the short status line on each row. No database here, so
 * it is tested on its own (tests/unit/proposal-board.test.ts).
 */
import type { PillTone, TaxKey } from "@/components/ui/basics";
import { daysBetween, isoDate } from "@/lib/tax-rules/dates";

export interface ProposalRow {
  id: string;
  ref: string;
  status: string;
  totalFils: number;
  client: string;
  /** Dubai dates (YYYY-MM-DD). */
  createdOn: string;
  sentOn: string | null;
  decidedOn: string | null;
  validUntil: string | null;
  services: { code: string; tax: TaxKey }[];
}

export const PROPOSAL_TABS = [
  { key: "open", label: "Open" },
  { key: "accepted", label: "Accepted" },
  { key: "closed", label: "Rejected or expired" },
  { key: "all", label: "All" },
] as const;
export type ProposalTab = (typeof PROPOSAL_TABS)[number]["key"];

export function isProposalTab(v: unknown): v is ProposalTab {
  return PROPOSAL_TABS.some((t) => t.key === v);
}

/** The groups, in the order they are shown. "Open" = the first three. */
const GROUPS = [
  { key: "approval", title: "Waiting for approval", hint: "The Head of department approves these before they can be sent.", statuses: ["pending_approval"], tab: "open" },
  { key: "sent", title: "Sent: waiting for the client", hint: "Longest wait first.", statuses: ["sent"], tab: "open" },
  { key: "draft", title: "Drafts", hint: "Not sent yet.", statuses: ["draft"], tab: "open" },
  { key: "accepted", title: "Accepted", hint: "The work and invoices were set up when the client accepted.", statuses: ["accepted"], tab: "accepted" },
  { key: "closed", title: "Rejected or expired", hint: null, statuses: ["rejected", "expired"], tab: "closed" },
] as const;

export interface ProposalGroup {
  key: (typeof GROUPS)[number]["key"];
  title: string;
  hint: string | null;
  rows: ProposalRow[];
  totalFils: number;
}

export function tabCounts(rows: ProposalRow[]): Record<ProposalTab, number> {
  const counts: Record<ProposalTab, number> = { open: 0, accepted: 0, closed: 0, all: rows.length };
  for (const r of rows) {
    const g = GROUPS.find((x) => (x.statuses as readonly string[]).includes(r.status));
    if (g) counts[g.tab] += 1;
  }
  return counts;
}

/** The groups one tab shows (empty groups left out). */
export function proposalGroups(rows: ProposalRow[], tab: ProposalTab): ProposalGroup[] {
  return GROUPS.filter((g) => tab === "all" || g.tab === tab)
    .map((g) => {
      const list = rows.filter((r) => (g.statuses as readonly string[]).includes(r.status));
      list.sort((a, b) => (g.key === "sent" ? cmp(a.sentOn, b.sentOn) : cmp(b.decidedOn ?? b.createdOn, a.decidedOn ?? a.createdOn)) || a.ref.localeCompare(b.ref));
      return { key: g.key, title: g.title, hint: g.hint, rows: list, totalFils: list.reduce((s, r) => s + r.totalFils, 0) };
    })
    .filter((g) => g.rows.length > 0);
}

function cmp(a: string | null, b: string | null): number {
  return (a ?? "").localeCompare(b ?? "");
}

function ago(days: number): string {
  return days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
}

/** The pill on a row: what is happening with this proposal, in a few words. */
export function rowStatus(r: ProposalRow, today: string, noReplyDays: number): { label: string; tone: PillTone } {
  switch (r.status) {
    case "draft":
      return { label: "Draft", tone: "grey" };
    case "pending_approval":
      return { label: "Waiting for approval", tone: "amber" };
    case "sent": {
      if (!r.sentOn) return { label: "Sent", tone: "blue" };
      const days = daysBetween(isoDate(r.sentOn), isoDate(today));
      return days >= noReplyDays ? { label: `No reply for ${days} days`, tone: "amber" } : { label: `Sent ${ago(days)}`, tone: "blue" };
    }
    case "accepted":
      return { label: "Accepted", tone: "green" };
    case "rejected":
      return { label: "Rejected", tone: "red" };
    case "expired":
      return { label: "Expired", tone: "grey" };
    default:
      return { label: r.status, tone: "grey" };
  }
}

/** The small grey line under the client name. */
export function rowDetail(r: ProposalRow, fmt: (iso: string | null) => string): string {
  const parts = [r.ref];
  if (r.status === "sent" && r.validUntil) parts.push(`Valid until ${fmt(r.validUntil)}`);
  else if (r.status === "accepted" && r.decidedOn) parts.push(`Accepted ${fmt(r.decidedOn)}`);
  else if (r.status === "rejected" && r.decidedOn) parts.push(`Rejected ${fmt(r.decidedOn)}`);
  else if (r.status === "expired" && r.validUntil) parts.push(`Was valid until ${fmt(r.validUntil)}`);
  else parts.push(`Created ${fmt(r.createdOn)}`);
  return parts.join(" · ");
}

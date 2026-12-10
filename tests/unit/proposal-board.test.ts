import { describe, expect, it } from "vitest";
import { proposalGroups, rowDetail, rowStatus, tabCounts, type ProposalRow } from "@/lib/proposals/board";

const row = (over: Partial<ProposalRow>): ProposalRow => ({
  id: over.ref ?? "x",
  ref: "FA-TAX-2026-0001",
  status: "draft",
  totalFils: 100_000,
  client: "Test LLC",
  createdOn: "2026-12-01",
  sentOn: null,
  decidedOn: null,
  validUntil: null,
  services: [],
  ...over,
});

const rows: ProposalRow[] = [
  row({ ref: "FA-TAX-2026-0001", status: "draft", createdOn: "2026-12-01" }),
  row({ ref: "FA-TAX-2026-0002", status: "draft", createdOn: "2026-12-05" }),
  row({ ref: "FA-TAX-2026-0003", status: "pending_approval" }),
  row({ ref: "FA-TAX-2026-0004", status: "sent", sentOn: "2026-12-08", totalFils: 200_000 }),
  row({ ref: "FA-TAX-2026-0005", status: "sent", sentOn: "2026-11-20", totalFils: 300_000 }),
  row({ ref: "FA-TAX-2026-0006", status: "accepted", decidedOn: "2026-11-02" }),
  row({ ref: "FA-TAX-2026-0007", status: "accepted", decidedOn: "2026-11-30" }),
  row({ ref: "FA-TAX-2026-0008", status: "rejected", decidedOn: "2026-11-15" }),
  row({ ref: "FA-TAX-2026-0009", status: "expired", validUntil: "2026-10-31" }),
];

describe("the Proposals page", () => {
  it("counts each tab", () => {
    expect(tabCounts(rows)).toEqual({ open: 5, accepted: 2, closed: 2, all: 9 });
  });

  it("the Open tab: approval first, then sent (longest wait first), then drafts (newest first)", () => {
    const groups = proposalGroups(rows, "open");
    expect(groups.map((g) => g.key)).toEqual(["approval", "sent", "draft"]);
    expect(groups[1]?.rows.map((r) => r.ref)).toEqual(["FA-TAX-2026-0005", "FA-TAX-2026-0004"]);
    expect(groups[1]?.totalFils).toBe(500_000);
    expect(groups[2]?.rows.map((r) => r.ref)).toEqual(["FA-TAX-2026-0002", "FA-TAX-2026-0001"]);
  });

  it("other tabs, and All shows every group; empty groups are left out", () => {
    expect(proposalGroups(rows, "accepted").map((g) => g.rows.map((r) => r.ref))).toEqual([["FA-TAX-2026-0007", "FA-TAX-2026-0006"]]);
    expect(proposalGroups(rows, "closed")[0]?.rows).toHaveLength(2);
    expect(proposalGroups(rows, "all").map((g) => g.key)).toEqual(["approval", "sent", "draft", "accepted", "closed"]);
    expect(proposalGroups(rows.filter((r) => r.status !== "pending_approval"), "open").map((g) => g.key)).toEqual(["sent", "draft"]);
  });

  it("a sent proposal says how long it has waited, amber from the no-reply setting", () => {
    const sent = row({ status: "sent", sentOn: "2026-11-25" });
    expect(rowStatus(sent, "2026-12-09", 14)).toEqual({ label: "No reply for 14 days", tone: "amber" });
    expect(rowStatus(sent, "2026-12-08", 14)).toEqual({ label: "Sent 13 days ago", tone: "blue" });
    expect(rowStatus(row({ status: "sent", sentOn: "2026-12-09" }), "2026-12-09", 14).label).toBe("Sent today");
    expect(rowStatus(row({ status: "sent", sentOn: "2026-12-08" }), "2026-12-09", 14).label).toBe("Sent yesterday");
  });

  it("the grey line under the name", () => {
    const fmt = (d: string | null) => d ?? "";
    expect(rowDetail(row({ status: "sent", validUntil: "2027-01-09" }), fmt)).toBe("FA-TAX-2026-0001 · Valid until 2027-01-09");
    expect(rowDetail(row({ status: "accepted", decidedOn: "2026-11-30" }), fmt)).toBe("FA-TAX-2026-0001 · Accepted 2026-11-30");
    expect(rowDetail(row({ status: "draft" }), fmt)).toBe("FA-TAX-2026-0001 · Created 2026-12-01");
  });
});

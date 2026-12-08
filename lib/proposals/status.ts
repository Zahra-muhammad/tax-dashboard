import type { PillTone } from "@/components/ui/basics";

export const PROPOSAL_STATUS: Record<string, { label: string; tone: PillTone }> = {
  draft: { label: "Draft", tone: "grey" },
  pending_approval: { label: "Waiting for approval", tone: "amber" },
  sent: { label: "Sent", tone: "grey" },
  accepted: { label: "Accepted", tone: "green" },
  rejected: { label: "Rejected", tone: "red" },
  expired: { label: "Expired", tone: "red" },
};

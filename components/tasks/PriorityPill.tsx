import { Pill } from "@/components/ui/basics";

/** Shown only when the Head asked for more than the usual: "High" or "Urgent". */
export function PriorityPill({ priority }: { priority: string | null | undefined }) {
  if (priority === "urgent") return <Pill tone="red">Urgent</Pill>;
  if (priority === "high") return <Pill tone="amber">High priority</Pill>;
  return null;
}

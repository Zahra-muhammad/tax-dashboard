"use client";

import { usePathname } from "next/navigation";
import { SlidingTabs } from "@/components/motion/SlidingTabs";

export function SettingsTabs({ tabs }: { tabs: { href: string; label: string }[] }) {
  const pathname = usePathname();
  return <SlidingTabs look="line" label="Settings sections" className="mb-6" items={tabs.map((t) => ({ key: t.href, href: t.href, current: pathname === t.href, label: t.label }))} />;
}

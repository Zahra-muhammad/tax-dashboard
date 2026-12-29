import type { ReactNode } from "react";
import { NoAccess, PageHeader } from "@/components/ui/basics";
import { SettingsTabs } from "@/components/settings/SettingsTabs";
import { userFor } from "@/lib/auth/session";

export default async function SettingsLayout({ children }: { children: ReactNode }) {
  const { user, allowed } = await userFor("settings");
  if (!allowed) return <NoAccess area="Settings" who="the Admin (and the Head of department, to confirm tax rules)" />;

  const tabs =
    user.role === "admin"
      ? [
          { href: "/settings/general", label: "General" },
          { href: "/settings/users", label: "Users & roles" },
          { href: "/settings/services", label: "Services" },
          { href: "/settings/trackers", label: "Trackers" },
          { href: "/settings/rules", label: "Tax rules" },
          { href: "/settings/holidays", label: "Holidays" },
          { href: "/settings/templates", label: "Email templates" },
          { href: "/settings/bundles", label: "Bundles" },
          { href: "/settings/jobs", label: "Daily jobs" },
          { href: "/settings/audit", label: "Audit log" },
          { href: "/settings/assistant", label: "Assistant log" },
          { href: "/settings/emails", label: "Notification emails (demo)" },
        ]
      : [
          { href: "/settings/rules", label: "Tax rules to confirm" },
          { href: "/settings/approval", label: "Proposal approval" },
        ];

  return (
    <>
      <PageHeader
        title="Settings"
        description={user.role === "admin" ? "Everything the rest of the app uses." : "As Head of department you confirm each tax rule once."}
      />
      <SettingsTabs tabs={tabs} />
      {children}
    </>
  );
}

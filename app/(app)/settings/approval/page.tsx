import type { Metadata } from "next";
import Link from "next/link";
import { Card, CardHeader, NoAccess } from "@/components/ui/basics";
import { userFor } from "@/lib/auth/session";
import { formatAed } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Proposal approval" };

/**
 * For the Head of department: the minimum fee below which a proposal needs their approval.
 * Read-only here. The Head decides the figure and an Admin enters it (Settings → General).
 * Not set: no proposal needs approval.
 */
export default async function ApprovalSettingsPage() {
  const { user, allowed } = await userFor("settings");
  if (!allowed) return <NoAccess area="Proposal approval" who="the Head of department and the Admin" />;
  const supabase = await createClient();
  const { data, error } = await supabase.from("settings").select("value, label").eq("key", "min_fee_for_approval_fils").single();
  if (error) throw error;
  const fils = typeof data.value === "number" ? data.value : null;

  return (
    <Card>
      <CardHeader title={String(data.label)} />
      <div className="space-y-2 px-5 py-4" data-testid="min-fee-setting">
        <p className="text-[14px]" data-testid="min-fee-now">
          {fils === null ? (
            <span className="text-amber-fg">Not set yet: no proposal needs approval until it is set.</span>
          ) : (
            <>
              Now: <strong>{formatAed(fils)}</strong>. A proposal with any fee below this needs your approval before it is sent.
            </>
          )}
        </p>
        <p className="text-[13px] text-muted">
          You decide the figure; an Admin enters it
          {user.role === "admin" ? (
            <>
              {" "}
              in <Link href="/settings/general" className="text-azure-strong underline">Settings → General</Link>
            </>
          ) : null}
          .
        </p>
      </div>
    </Card>
  );
}

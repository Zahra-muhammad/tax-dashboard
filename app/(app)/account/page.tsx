import type { Metadata } from "next";
import { removeMfa } from "./actions";
import { MfaSetup } from "@/components/account/MfaSetup";
import { NotificationSettings } from "@/components/account/NotificationSettings";
import { Button, ButtonLink, Card, CardHeader, PageHeader, Pill } from "@/components/ui/basics";
import { ROLE_LABELS } from "@/lib/auth/permissions";
import { getCurrentUser } from "@/lib/auth/session";
import { rowsOf } from "@/lib/data/must";
import type { Delivery, NotificationType } from "@/lib/notifications/types";
import { createClient } from "@/lib/supabase/server";
import { canUseTwoStepLogin } from "@/lib/auth/permissions";

export const metadata: Metadata = { title: "Your account" };

export default async function AccountPage() {
  const user = await getCurrentUser();
  const supabase = await createClient();
  const { data: factors } = await supabase.auth.mfa.listFactors();
  const verified = (factors?.totp ?? []).filter((f) => f.status === "verified");
  const canUseMfa = canUseTwoStepLogin(user.role);
  const chosen = rowsOf(await supabase.from("notification_settings").select("type, delivery").eq("user_id", user.id));
  const current = Object.fromEntries(chosen.map((s) => [String(s.type), String(s.delivery)])) as Partial<Record<NotificationType, Delivery>>;
  const me = await supabase.from("profiles").select("email_notifications").eq("id", user.id).maybeSingle();
  if (me.error) throw me.error; // never show "off" because a read failed

  return (
    <>
      <PageHeader title="Your account" />
      <div className="space-y-6">
        <Card>
          <CardHeader title={user.full_name} subtitle={`${user.email} · ${ROLE_LABELS[user.role]}`} />
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
            <p className="text-[13px] text-muted">Use a strong password you don’t use anywhere else.</p>
            <ButtonLink href="/reset-password">Change password</ButtonLink>
          </div>
        </Card>

        <Card id="notifications" className="scroll-mt-4">
          <CardHeader title="Notifications" subtitle="What you want to hear about. Only you can see and change this." />
          <NotificationSettings current={current} emailMe={me.data?.email_notifications === true} />
        </Card>

        {canUseMfa ? (
          <Card>
            <CardHeader
              title="Two-step login"
              subtitle="Recommended for the Admin and the Head of department: after your password, you also enter a code from your phone."
              action={verified.length > 0 ? <Pill tone="green">On</Pill> : <Pill>Off</Pill>}
            />
            <div className="px-5 py-5">
              {verified.length > 0 ? (
                <form action={removeMfa} className="flex flex-wrap items-center justify-between gap-3">
                  <input type="hidden" name="factorId" value={verified[0]?.id ?? ""} />
                  <p className="text-[13px] text-muted">You’re asked for a code from your authenticator app each time you log in.</p>
                  <Button type="submit" variant="danger">
                    Switch off
                  </Button>
                </form>
              ) : (
                <MfaSetup />
              )}
            </div>
          </Card>
        ) : null}
      </div>
    </>
  );
}

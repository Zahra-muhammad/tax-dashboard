import type { Metadata } from "next";
import { AuthCard } from "@/components/auth/AuthCard";
import { MfaForm } from "@/components/auth/forms";
import { signOut } from "@/app/login/actions";
import { safeNextPath } from "@/lib/safe-redirect";

export const metadata: Metadata = { title: "Two-step login" };

export default async function MfaPage({ searchParams }: PageProps<"/login/mfa">) {
  const params = await searchParams;
  return (
    <AuthCard
      title="Two-step login"
      subtitle="Open your authenticator app and enter the 6-digit code for FinApt Tax."
      footer={
        <form action={signOut}>
          <button type="submit" className="hover:text-ink hover:underline">
            Use a different account
          </button>
        </form>
      }
    >
      <MfaForm next={safeNextPath(params.next)} />
    </AuthCard>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { AuthCard } from "@/components/auth/AuthCard";
import { LoginForm } from "@/components/auth/forms";
import { FormMessage } from "@/components/ui/form";
import { safeNextPath } from "@/lib/safe-redirect";

export const metadata: Metadata = { title: "Log in" };

const REASONS: Record<string, string> = {
  idle: "You were logged out after 8 hours without activity.",
  inactive: "This account is not active. Please ask the Admin.",
  "signed-out": "You've logged out.",
  "link-expired": "That link has expired or was already used. Please request a new one.",
};

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const params = await searchParams;
  const reason = typeof params.reason === "string" ? REASONS[params.reason] : undefined;
  const next = safeNextPath(params.next);
  return (
    <AuthCard
      title="Log in"
      subtitle="Use your FinApt work email."
      footer={
        <Link href="/forgot-password" className="hover:text-ink hover:underline">
          Forgot your password?
        </Link>
      }
    >
      {reason ? (
        <div className="mb-4">
          <FormMessage tone="info">{reason}</FormMessage>
        </div>
      ) : null}
      <LoginForm next={next} />
    </AuthCard>
  );
}

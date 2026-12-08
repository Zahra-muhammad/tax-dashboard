import type { Metadata } from "next";
import { AuthCard } from "@/components/auth/AuthCard";
import { NewPasswordForm } from "@/components/auth/forms";

export const metadata: Metadata = { title: "Choose a new password" };

export default async function ResetPasswordPage({ searchParams }: PageProps<"/reset-password">) {
  const params = await searchParams;
  const first = params.first === "1";
  return (
    <AuthCard
      title={first ? "Choose your own password" : "Choose a new password"}
      subtitle={first ? "Your account was set up with a temporary password. Please replace it now." : undefined}
    >
      <NewPasswordForm />
    </AuthCard>
  );
}

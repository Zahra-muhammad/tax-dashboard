import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthCard } from "@/components/auth/AuthCard";
import { previewEnabled, publicEnvOrNull } from "@/lib/env";

export const metadata: Metadata = { title: "Setup needed" };
export const dynamic = "force-dynamic";

/** Shown until .env.local has the Supabase details. */
export default function SetupPage() {
  if (publicEnvOrNull()) redirect("/login");
  return (
    <AuthCard title="Setup needed" subtitle="The app isn't connected to Supabase yet.">
      <ol className="list-decimal space-y-2 pl-5 text-[13px] text-muted">
        <li>
          Make a file called <code>.env.local</code> with the values listed in the README (section 1.2).
        </li>
        <li>Fill in the Supabase URL, keys and database connection string.</li>
        <li>
          Run <code>npm run db:push</code>, then <code>npm run seed</code>.
        </li>
        <li>Restart <code>npm run dev</code>.</li>
      </ol>
      {previewEnabled() ? (
        <div className="mt-5 border-t border-line pt-4 text-[13px]">
          <p className="text-muted">Just want to look around first?</p>
          <Link href="/dashboard" className="mt-1 inline-block font-medium hover:underline">
            Open the preview with fake data →
          </Link>
        </div>
      ) : null}
    </AuthCard>
  );
}

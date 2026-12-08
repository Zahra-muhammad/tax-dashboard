import type { Metadata } from "next";
import { ButtonLink, Card, EmptyState, PageHeader } from "@/components/ui/basics";

export const metadata: Metadata = { title: "Not in the preview yet" };

/** Every page that isn't part of the preview yet (task and client pages, settings, forms ...). */
export default function NotInPreviewPage() {
  return (
    <>
      <PageHeader title="Not in the preview yet" />
      <Card>
        <EmptyState title="This page isn't in the preview yet" icon="◌">
          <p>The preview shows the Dashboard, My Work, Tasks and Clients with the fake demo data. The other pages open once Supabase is connected.</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <ButtonLink href="/dashboard">Dashboard</ButtonLink>
            <ButtonLink href="/my-work">My Work</ButtonLink>
            <ButtonLink href="/tasks">Tasks</ButtonLink>
            <ButtonLink href="/clients">Clients</ButtonLink>
          </div>
        </EmptyState>
      </Card>
    </>
  );
}

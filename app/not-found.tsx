import { ButtonLink, Card, EmptyState } from "@/components/ui/basics";

export default function NotFound() {
  return (
    <div className="mx-auto mt-16 max-w-lg px-4">
      <Card>
        <EmptyState title="We couldn't find that page" icon="?">
          <p>It may have moved, or the link may be wrong.</p>
          <div className="mt-4">
            <ButtonLink href="/dashboard">Go to the dashboard</ButtonLink>
          </div>
        </EmptyState>
      </Card>
    </div>
  );
}

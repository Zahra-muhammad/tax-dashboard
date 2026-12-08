"use client";

import { useEffect } from "react";
import { Button, Card, EmptyState } from "@/components/ui/basics";

/**
 * A page inside the app failed (for example a database read): the sidebar stays, and the page
 * shows a plain message instead of an empty list. The details go to the log; the reference
 * lets the Admin find them.
 */
export default function AppErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="mx-auto mt-10 max-w-lg">
      <Card>
        <EmptyState title="Something went wrong on this page" icon="!">
          <p>Nothing was lost. Please try again. If it keeps happening, tell the Admin{error.digest ? ` and mention reference ${error.digest}` : ""}.</p>
          <div className="mt-4">
            <Button type="button" onClick={reset}>
              Try again
            </Button>
          </div>
        </EmptyState>
      </Card>
    </div>
  );
}

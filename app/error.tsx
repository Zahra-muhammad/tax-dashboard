"use client";

import { useEffect } from "react";
import { Button, Card, EmptyState } from "@/components/ui/basics";

/** Never a blank screen: a plain message, with the details kept in the log. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="mx-auto mt-16 max-w-lg px-4">
      <Card>
        <EmptyState title="Something went wrong on this page" icon="!">
          <p>Please try again. If it keeps happening, tell the Admin{error.digest ? ` and mention reference ${error.digest}` : ""}.</p>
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

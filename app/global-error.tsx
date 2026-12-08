"use client";

/** Last line of defence if even the main layout fails. Plain HTML, no app styles. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", background: "#F6F6F4", color: "#1C1C1E", padding: "64px 16px" }}>
        <div style={{ maxWidth: 480, margin: "0 auto", background: "#fff", border: "1px solid #ECECE8", borderRadius: 14, padding: 24 }}>
          <h1 style={{ fontSize: 18, margin: 0 }}>FinApt Tax hit a problem</h1>
          <p style={{ color: "#6E6E73", fontSize: 14 }}>
            Please try again. If it keeps happening, tell the Admin{error.digest ? ` (reference ${error.digest})` : ""}.
          </p>
          <button type="button" onClick={reset} style={{ marginTop: 8, padding: "8px 14px", borderRadius: 10, border: 0, background: "#1C1C1E", color: "#fff" }}>
            Try again
          </button>
        </div>
      </body>
    </html>
  );
}

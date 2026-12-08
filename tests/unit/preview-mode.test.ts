import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { previewEnabled } from "@/lib/env";
import { previewRoute } from "@/lib/supabase/proxy";

afterEach(() => {
  vi.unstubAllEnvs();
});

function noSupabase() {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
}

describe("preview mode switch", () => {
  it("is on in `npm run dev` while Supabase isn't connected", () => {
    vi.stubEnv("NODE_ENV", "development");
    noSupabase();
    expect(previewEnabled()).toBe(true);
  });

  it("is never on in a production build", () => {
    vi.stubEnv("NODE_ENV", "production");
    noSupabase();
    expect(previewEnabled()).toBe(false);
  });

  it("switches off as soon as Supabase is connected", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://abcdefghijklmnop.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "x".repeat(40));
    expect(previewEnabled()).toBe(false);
  });

  it("stays on while .env.local still has the example placeholder", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://your-project-ref.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    expect(previewEnabled()).toBe(true);
  });
});

describe("preview routes", () => {
  const go = (path: string) => previewRoute(new NextRequest(new URL(path, "http://localhost:3000")));

  it("serves the normal addresses from app/preview, keeping the search", () => {
    expect(go("/clients?q=noor").headers.get("x-middleware-rewrite")).toBe("http://localhost:3000/preview/clients?q=noor");
    expect(go("/tasks/123").headers.get("x-middleware-rewrite")).toBe("http://localhost:3000/preview/tasks/123");
  });

  it("opens the dashboard instead of the home and login pages", () => {
    expect(go("/").headers.get("location")).toBe("http://localhost:3000/dashboard");
    expect(go("/login").headers.get("location")).toBe("http://localhost:3000/dashboard");
  });

  it("sends typed /preview addresses to the normal address", () => {
    expect(go("/preview/tasks?filter=overdue").headers.get("location")).toBe("http://localhost:3000/tasks?filter=overdue");
    expect(go("/preview").headers.get("location")).toBe("http://localhost:3000/dashboard");
  });

  it("leaves the setup page alone", () => {
    const res = go("/setup");
    expect(res.headers.get("x-middleware-rewrite")).toBeNull();
    expect(res.headers.get("location")).toBeNull();
  });
});

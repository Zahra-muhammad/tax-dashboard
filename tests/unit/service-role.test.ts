/**
 * The service role key rules (agreed 26 Nov 2026), checked on the source code:
 *   - read in exactly one app file, lib/supabase/admin.ts, which is server-only;
 *   - that file hands out the client only through checked entry points;
 *   - only server files import it; never a client component;
 *   - no secret is ever a NEXT_PUBLIC_ variable;
 *   - nothing logs it.
 * The built browser files are checked separately: tests/bundle/no-secrets.test.ts.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "..", "..");
const APP_DIRS = ["app", "components", "lib"];
const SKIP = new Set(["node_modules", ".next", "calculator", "uae-ct-calculator-FIXED (6)"]);

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (/\.(ts|tsx|mts|js|mjs)$/.test(name)) out.push(full);
  }
  return out;
}

const rel = (f: string) => path.relative(ROOT, f).split(path.sep).join("/");
const appFiles = [...APP_DIRS.flatMap((d) => walk(path.join(ROOT, d))), path.join(ROOT, "proxy.ts")].filter((f) => !/\.test\.tsx?$/.test(f));
const source = new Map(appFiles.map((f) => [rel(f), readFileSync(f, "utf8")]));

const isClientFile = (text: string) => /^\s*(["'])use client\1/m.test(text.split("\n").slice(0, 5).join("\n"));
const isServerFile = (file: string, text: string) =>
  /^\s*(["'])use server\1/m.test(text.split("\n").slice(0, 5).join("\n")) ||
  /^import\s+["']server-only["']/m.test(text) ||
  /^app\/api\/.+\/route\.tsx?$/.test(file);

describe("service role key: source rules", () => {
  it("is read in exactly one app file, lib/supabase/admin.ts", () => {
    const readers = [...source].filter(([, t]) => t.includes("SUPABASE_SERVICE_ROLE_KEY")).map(([f]) => f);
    expect(readers).toEqual(["lib/supabase/admin.ts"]);
  });

  it("lib/supabase/admin.ts is server-only and exports only the checked entry points", () => {
    const text = source.get("lib/supabase/admin.ts") ?? "";
    expect(text.startsWith('import "server-only";')).toBe(true);
    const exported = [...text.matchAll(/^export\s+(?:async\s+)?function\s+(\w+)/gm)].map((m) => m[1]).sort();
    expect(exported).toEqual(["adminClientForCron", "adminClientForLoginLimiter", "adminClientForRoles"]);
    expect(text).not.toMatch(/export\s+(const|let|default)/);
  });

  it("is imported only by server files, never by a client component", () => {
    const importers = [...source].filter(([, t]) => /from\s+["']@\/lib\/supabase\/admin["']/.test(t));
    expect(importers.length).toBeGreaterThan(0);
    for (const [file, text] of importers) {
      expect(isClientFile(text), `${file} is a client component`).toBe(false);
      expect(isServerFile(file, text), `${file} must be "use server", import "server-only", or be a route handler`).toBe(true);
    }
  });

  it("each entry point is used only where it belongs", () => {
    const users = (name: string) => [...source].filter(([f, t]) => f !== "lib/supabase/admin.ts" && new RegExp(`\\b${name}\\b`).test(t)).map(([f]) => f).sort();
    expect(users("adminClientForLoginLimiter")).toEqual(["lib/auth/rate-limit.ts"]);
    expect(users("adminClientForCron").every((f) => f.startsWith("app/api/cron/"))).toBe(true);
    // Settings → Users asks for Admin
    const settings = source.get("app/(app)/settings/actions.ts") ?? "";
    const calls = [...settings.matchAll(/adminClientForRoles\(([^)]*)\)/g)].map((m) => m[1]);
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every((a) => a === '["admin"]')).toBe(true);
  });

  it("no secret is ever a NEXT_PUBLIC_ variable", () => {
    // the code, and the README's list of what goes in .env.local
    const files = [...source.values(), readFileSync(path.join(ROOT, "README.md"), "utf8")];
    const names = new Set(files.flatMap((t) => [...t.matchAll(/NEXT_PUBLIC_[A-Z0-9_]+/g)].map((m) => m[0])));
    for (const n of names) expect(n, n).not.toMatch(/SERVICE|SECRET|DB_URL|PASSWORD|RESEND|CRON|PRIVATE/);
  });

  it("nothing logs or prints a secret's value (scripts included)", () => {
    const secretValue = /\benv\.(SUPABASE_SERVICE_ROLE_KEY|JOBS_DB_URL|SUPABASE_DB_URL|RESEND_API_KEY|CRON_SECRET)\b/;
    const scripts = walk(path.join(ROOT, "scripts")).map((f) => [rel(f), readFileSync(f, "utf8")] as const);
    for (const [file, text] of [...source, ...scripts]) {
      for (const line of text.split("\n")) {
        if (/console\.\w+\(|logError\(/.test(line)) expect(line, file).not.toMatch(secretValue);
      }
    }
  });

  it("every .env file is git-ignored (no example file either), and the README's list holds no real key", () => {
    expect(readFileSync(path.join(ROOT, ".gitignore"), "utf8")).toMatch(/^\.env\*$/m);
    expect(existsSync(path.join(ROOT, ".env.example"))).toBe(false);
    const readme = readFileSync(path.join(ROOT, "README.md"), "utf8");
    expect(readme).not.toMatch(/eyJ[A-Za-z0-9_-]{10,}\.eyJ/); // a JWT
    expect(readme).not.toMatch(/sb_(secret|publishable)_[A-Za-z0-9]/);
  });
});

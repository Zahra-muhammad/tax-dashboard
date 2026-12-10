/**
 * npm run test:bundle   (after npm run build)
 *
 * Checks the files the browser downloads (.next/static) for secrets:
 *   - the real service role key (and the other server secrets) from .env.local
 *     or the environment, when they are set;
 *   - any Supabase key whose role is service_role (whatever its value);
 *   - new-style secret keys (sb_secret_...) and database connection strings;
 *   - the secret variable names themselves (a sign server code leaked in).
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "..", "..");
const STATIC = path.join(ROOT, ".next", "static");

const envFile = path.join(ROOT, ".env.local");
if (existsSync(envFile)) process.loadEnvFile(envFile);

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

/** The role inside a Supabase JWT key ("anon", "service_role"...), or null if it isn't one. */
function jwtRole(token: string): string | null {
  const payload = token.split(".")[1];
  if (!payload) return null;
  try {
    const json = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { role?: unknown };
    return typeof json.role === "string" ? json.role : null;
  } catch {
    return null;
  }
}

describe("built browser files (.next/static) hold no secrets", () => {
  it("there is a build to check", () => {
    expect(existsSync(STATIC), "Run `npm run build` first.").toBe(true);
  });

  const files = existsSync(STATIC) ? walk(STATIC).filter((f) => /\.(js|mjs|css|html|json|txt|map)$/.test(f)) : [];
  const contents = files.map((f) => ({ file: path.relative(ROOT, f), text: readFileSync(f, "utf8") }));

  it("doesn't contain the real server secrets", () => {
    const secrets = ["SUPABASE_SERVICE_ROLE_KEY", "JOBS_DB_URL", "SUPABASE_DB_URL", "RESEND_API_KEY", "CRON_SECRET", "ASSISTANT_API_KEY"]
      .map((name) => ({ name, value: process.env[name] ?? "" }))
      .filter((s) => s.value.length >= 16 && !/your-|YOUR-/.test(s.value));
    for (const s of secrets) {
      const hit = contents.find((c) => c.text.includes(s.value));
      expect(hit?.file, `the value of ${s.name} is in a browser file`).toBeUndefined();
    }
  });

  it("doesn't contain any service_role key, secret key or database connection string", () => {
    for (const { file, text } of contents) {
      for (const m of text.matchAll(/eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g)) {
        expect(jwtRole(m[0]), `${file} holds a service_role key`).not.toBe("service_role");
      }
      expect(text, `${file} holds a Supabase secret key`).not.toMatch(/sb_secret_[A-Za-z0-9_-]{8,}/);
      expect(text, `${file} holds a Claude API key`).not.toMatch(/sk-ant-[A-Za-z0-9_-]{8,}/);
      expect(text, `${file} holds a database connection string`).not.toMatch(/postgres(?:ql)?:\/\/[^\s"'`]*:[^\s"'`@]+@/);
    }
  });

  it("doesn't even mention the secret variable names", () => {
    for (const { file, text } of contents) {
      expect(text, file).not.toMatch(/SUPABASE_SERVICE_ROLE_KEY|JOBS_DB_URL|SUPABASE_DB_URL|RESEND_API_KEY|CRON_SECRET/);
    }
  });
});

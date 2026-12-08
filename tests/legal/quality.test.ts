/**
 * Section 9 of the brief ("Strict quality rules"), the parts that are about the code itself.
 * These read the source files, so a rule can't quietly stop being true.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.join(__dirname, "..", "..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

/** Source files under these folders (relative paths, forward slashes). */
function files(dirs: string[], skip: RegExp = /$^/): string[] {
  const out: string[] = [];
  const walk = (rel: string) => {
    for (const name of readdirSync(path.join(ROOT, rel))) {
      const r = `${rel}/${name}`;
      if (name === "node_modules" || name.startsWith(".")) continue;
      if (statSync(path.join(ROOT, r)).isDirectory()) walk(r);
      else if (/\.(ts|tsx)$/.test(name) && !skip.test(r)) out.push(r);
    }
  };
  for (const d of dirs) if (existsSync(path.join(ROOT, d))) walk(d);
  return out;
}

// the calculator engine was moved in unchanged (the brief, Phase 8): it keeps its own settings
const ENGINE = /^lib\/calculator\/(engine|store)\//;

describe("section 9: the code", () => {
  it("TypeScript strict mode is on, and the app code never uses `any`", () => {
    const ts = JSON.parse(read("tsconfig.json")) as { compilerOptions: { strict?: boolean; noUncheckedIndexedAccess?: boolean } };
    expect(ts.compilerOptions.strict).toBe(true);
    expect(ts.compilerOptions.noUncheckedIndexedAccess).toBe(true);
    const offenders = files(["app", "lib", "components", "scripts"], ENGINE).filter((f) => /(:\s*any\b|\bas any\b|<any>|\bany\[\])/.test(read(f).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "")));
    expect(offenders).toEqual([]);
  });

  it("every server action checks its input with Zod on the server", () => {
    // the preview (npm run dev only, never in a production build) checks its one input against a fixed list
    const actions = files(["app", "lib"]).filter((f) => /^["']use server["'];?/m.test(read(f)) && !f.startsWith("app/preview/"));
    expect(actions.length).toBeGreaterThan(10);
    expect(actions.filter((f) => !/from "zod"/.test(read(f)))).toEqual([]);
  });

  it("every API address with an id in it checks the id is a real one (Zod) before using it", () => {
    const routes = files(["app/api"]).filter((f) => /\[[a-z]+\]/.test(f) && /route\.tsx?$/.test(f));
    expect(routes.length).toBeGreaterThan(3);
    expect(routes.filter((f) => !/z\.uuid\(\)/.test(read(f)))).toEqual([]);
  });

  it("money is whole fils: no floating-point maths in the money code", () => {
    const money = [...files(["lib/payments", "lib/proposals", "app/(app)/payments", "app/(app)/proposals", "app/api/payments"]), "lib/money.ts"];
    const offenders = money.filter((f) => !f.includes(".test.") && /\b(parseFloat|toFixed)\(/.test(read(f)));
    expect(offenders).toEqual([]);
  });

  it("tax logic is pure: lib/tax-rules reads nothing from the database or the network", () => {
    const rules = files(["lib/tax-rules"]).filter((f) => !f.includes(".test."));
    expect(rules.length).toBeGreaterThan(5);
    const imports = rules.flatMap((f) => [...read(f).matchAll(/^import .* from "([^"]+)";/gm)].map((m) => `${f}: ${m[1]}`));
    expect(imports.filter((i) => !/: \.\.?\//.test(i))).toEqual([]);
    expect(imports.filter((i) => /supabase|\/db\/|data\//.test(i))).toEqual([]);
  });

  it("CI runs the type-check, lint, unit and database tests, the build and the end-to-end tests on every push", () => {
    const ci = read(".github/workflows/ci.yml");
    expect(ci).toMatch(/^on:\s*\n\s+push:/m);
    for (const step of ["npm run typecheck", "npm run lint", "npm test", "npm run build", "npm run test:bundle", "npm run test:rls", "npm run test:e2e"]) expect(ci, step).toContain(`run: ${step}`);
  });

  it("never a blank screen: every part of the app has an error page, and errors are logged (Sentry when set)", () => {
    for (const f of ["app/error.tsx", "app/global-error.tsx", "app/(app)/error.tsx", "app/not-found.tsx"]) expect(existsSync(path.join(ROOT, f)), f).toBe(true);
    expect(read("app/(app)/error.tsx")).toMatch(/Something went wrong on this page/);
    expect(read("lib/log-error.ts")).toMatch(/SENTRY_DSN/);
  });
});

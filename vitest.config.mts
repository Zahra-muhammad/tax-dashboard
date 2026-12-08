import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": import.meta.dirname },
  },
  test: {
    projects: [
      {
        // Pure functions: tax rules, money, dates, permissions. No database.
        extends: true,
        test: {
          name: "unit",
          include: ["lib/**/*.test.{ts,tsx}", "tests/unit/**/*.test.{ts,tsx}", "tests/legal/**/*.test.{ts,tsx}"],
          environment: "node",
        },
      },
      {
        // The calculator's own 360 tests, brought in with its engine (lib/calculator/engine) unchanged.
        extends: true,
        test: {
          name: "calculator",
          include: ["tests/calculator/**/*.test.ts"],
          environment: "node",
        },
      },
      {
        // The real migrations on an in-process Postgres (PGlite): schema, RLS, triggers, seed.
        extends: true,
        test: {
          name: "db",
          include: ["tests/db/**/*.test.ts"],
          environment: "node",
          testTimeout: 60_000,
          hookTimeout: 180_000,
        },
      },
      {
        // After `npm run build`: no secret may reach the files the browser downloads.
        extends: true,
        test: {
          name: "bundle",
          include: ["tests/bundle/**/*.test.ts"],
          environment: "node",
        },
      },
      {
        // Live checks against the hosted Supabase project (skipped without .env.local).
        extends: true,
        test: {
          name: "rls",
          include: ["tests/rls/**/*.test.ts"],
          environment: "node",
          testTimeout: 60_000,
          hookTimeout: 120_000,
        },
      },
    ],
  },
});

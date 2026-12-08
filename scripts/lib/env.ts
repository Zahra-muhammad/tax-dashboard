/**
 * Loads the env file for command-line scripts and checks the values they need.
 * Default: .env.local (the TEST project, finapt-tax-test). For the live project, point
 * FINAPT_ENV_FILE at its own file, e.g. .env.live.local (see README "Two Supabase projects").
 */
import { existsSync } from "node:fs";
import path from "node:path";

export function envFileName(): string {
  return process.env.FINAPT_ENV_FILE?.trim() || ".env.local";
}

export function loadEnv(): void {
  const file = path.resolve(process.cwd(), envFileName());
  if (existsSync(file)) process.loadEnvFile(file);
  else if (process.env.FINAPT_ENV_FILE) {
    console.error(`\n${envFileName()} (from FINAPT_ENV_FILE) doesn't exist.\n`);
    process.exit(1);
  }
}

export function requireEnv(...names: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  const missing: string[] = [];
  for (const name of names) {
    const value = process.env[name];
    if (!value || value.includes("your-project-ref") || value.includes("YOUR-PASSWORD")) missing.push(name);
    else out[name] = value;
  }
  if (missing.length > 0) {
    console.error(`\nMissing in ${envFileName()}: ${missing.join(", ")}\nCopy .env.example to ${envFileName()} and fill them in (see README).\n`);
    process.exit(1);
  }
  return out;
}

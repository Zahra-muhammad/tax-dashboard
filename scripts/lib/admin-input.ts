/** Checks the answers typed into `npm run create-admin`. Pure, so it can be unit-tested. */
import { z } from "zod";
import { passwordProblems } from "../../lib/auth/password-policy";

export interface AdminInput {
  email: string;
  fullName: string;
  password: string;
  confirm: string;
}

export interface AdminInputProblems {
  email?: string;
  fullName?: string;
  password?: string[];
}

const emailSchema = z.email();

/** Returns the problems with each answer; an empty object means all good. */
export function adminInputProblems(input: AdminInput): AdminInputProblems {
  const out: AdminInputProblems = {};
  const email = input.email.trim();
  if (!emailSchema.safeParse(email).success) out.email = "Enter a valid email address.";
  if (input.fullName.trim().length < 2) out.fullName = "Enter the person's full name.";
  const problems = passwordProblems(input.password, email);
  if (input.password !== input.confirm) problems.push("The two passwords don't match.");
  if (problems.length > 0) out.password = problems;
  return out;
}

/**
 * What arrived from the keyboard, WITHOUT showing it, e.g.
 * "15 characters: 7 lowercase, 2 uppercase, 4 digits, 2 symbols".
 * Shown by `npm run create-admin:check`, so you can compare with what you typed
 * (use a test password there, not your real one).
 */
export function describeTyped(p: string): string {
  const count = (re: RegExp) => [...p].filter((c) => re.test(c)).length;
  const parts: [number, string][] = [
    [count(/[a-z]/), "lowercase"],
    [count(/[A-Z]/), "uppercase"],
    [count(/[0-9]/), "digits"],
    [count(/[!-/:-@[-`{-~]/), "symbols"],
    [count(/ /), "spaces"],
    [count(/[^\x20-\x7e]/), "unusual or invisible"],
  ];
  const n = [...p].length;
  const shown = parts.filter(([k]) => k > 0).map(([k, label]) => `${k} ${label}`);
  return `${n} ${n === 1 ? "character" : "characters"}${shown.length ? `: ${shown.join(", ")}` : ""}`;
}

/**
 * The only flag is --dry-run, and it is baked into `npm run create-admin:check`.
 * Flags can't be passed through `npm run x -- --flag` reliably: in PowerShell the
 * `--` is swallowed and npm then takes the flag for itself.
 */
export interface AdminArgs {
  /** check the answers only: don't read .env.local, don't connect, create nothing */
  dryRun: boolean;
  /** someone tried --password: refused, because it would be saved in the terminal history */
  passwordOnCommandLine: boolean;
}

export function parseAdminArgs(argv: readonly string[]): AdminArgs {
  return {
    dryRun: argv.includes("--dry-run"),
    passwordOnCommandLine: argv.some((a) => a === "--password" || a.startsWith("--password=")),
  };
}

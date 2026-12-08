import { z } from "zod";

/**
 * Strong passwords for staff accounts: at least 12 characters with a lowercase
 * letter, an uppercase letter, a number and a symbol, and not built from the
 * person's own email name. (Also set the same minimums in the Supabase
 * dashboard: Authentication > Policies / Password requirements.)
 */
export const PASSWORD_MIN_LENGTH = 12;

export function passwordProblems(password: string, email?: string): string[] {
  const problems: string[] = [];
  if (password.length < PASSWORD_MIN_LENGTH) problems.push(`Use at least ${PASSWORD_MIN_LENGTH} characters.`);
  if (password.length > 128) problems.push("Use at most 128 characters.");
  if (!/[a-z]/.test(password)) problems.push("Add a lowercase letter.");
  if (!/[A-Z]/.test(password)) problems.push("Add an uppercase letter.");
  if (!/[0-9]/.test(password)) problems.push("Add a number.");
  if (!/[^A-Za-z0-9]/.test(password)) problems.push("Add a symbol, such as ! or #.");
  const name = email?.split("@")[0]?.toLowerCase();
  if (name && name.length >= 4 && password.toLowerCase().includes(name)) {
    problems.push("Don't use your email name in your password.");
  }
  return problems;
}

export const newPasswordSchema = z
  .object({
    email: z.string().optional(),
    password: z.string(),
    confirm: z.string(),
  })
  .superRefine((value, ctx) => {
    for (const message of passwordProblems(value.password, value.email)) {
      ctx.addIssue({ code: "custom", path: ["password"], message });
    }
    if (value.password !== value.confirm) {
      ctx.addIssue({ code: "custom", path: ["confirm"], message: "The two passwords don't match." });
    }
  });

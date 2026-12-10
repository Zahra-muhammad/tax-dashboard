import { z } from "zod";

/**
 * Staff passwords: any password of at least 8 characters. No capital letters, numbers or
 * symbols are required (user, 10 Dec 2026: the rules took staff too long at first login).
 * Supabase must not ask for more: in the Supabase dashboard, Authentication > Providers >
 * Email, keep "Minimum password length" at 8 or less and "Password requirements" at
 * "No required characters", or Supabase refuses passwords this app accepts.
 */
export const PASSWORD_MIN_LENGTH = 8;

export function passwordProblems(password: string): string[] {
  const problems: string[] = [];
  if (password.length < PASSWORD_MIN_LENGTH) problems.push(`Use at least ${PASSWORD_MIN_LENGTH} characters.`);
  if (password.length > 128) problems.push("Use at most 128 characters.");
  return problems;
}

export const newPasswordSchema = z
  .object({
    email: z.string().optional(),
    password: z.string(),
    confirm: z.string(),
  })
  .superRefine((value, ctx) => {
    for (const message of passwordProblems(value.password)) {
      ctx.addIssue({ code: "custom", path: ["password"], message });
    }
    if (value.password !== value.confirm) {
      ctx.addIssue({ code: "custom", path: ["confirm"], message: "The two passwords don't match." });
    }
  });

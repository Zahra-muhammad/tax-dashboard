/** The five demo logins. Fake people, ".test" addresses that can never receive mail. */
import type { Role } from "../../lib/auth/permissions";

export const DEMO_USERS: readonly { key: "admin" | "head" | "staff1" | "staff2" | "staff3"; role: Role; email: string; fullName: string }[] = [
  { key: "admin", role: "admin", email: "sara.malik@demo.finapt.test", fullName: "Sara Malik" },
  { key: "head", role: "head", email: "hamza.qureshi@demo.finapt.test", fullName: "Hamza Qureshi" },
  { key: "staff1", role: "staff", email: "priya.nair@demo.finapt.test", fullName: "Priya Nair" },
  { key: "staff2", role: "staff", email: "yousef.saleh@demo.finapt.test", fullName: "Yousef Saleh" },
  { key: "staff3", role: "staff", email: "daniel.brooks@demo.finapt.test", fullName: "Daniel Brooks" },
];

/** Demo password (override with DEMO_PASSWORD in .env.local). Meets the password policy. */
export function demoPassword(): string {
  return process.env.DEMO_PASSWORD || "FinApt-Demo-2026!";
}

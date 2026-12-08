import { expect, type Page } from "@playwright/test";
import { existsSync } from "node:fs";
import { DEMO_USERS, demoPassword } from "../scripts/seed/users";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const supabaseConfigured = url.startsWith("http") && !url.includes("your-project-ref");

export async function logIn(page: Page, key: (typeof DEMO_USERS)[number]["key"]) {
  const user = DEMO_USERS.find((u) => u.key === key);
  if (!user) throw new Error(key);
  await page.goto("/login");
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password").fill(demoPassword());
  await page.getByRole("button", { name: "Log in" }).click();
  // the dev server compiles the dashboard on its first visit, which can take a while
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 30_000 });
  return user;
}

/** A tiny valid PDF for upload tests. */
export const TINY_PDF = Buffer.from(
  "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n",
);

export function uniqueSuffix(): string {
  return `${Date.now()}`.slice(-9);
}

/** 15-digit fake TRN that won't clash with demo data. */
export function fakeTrn(): string {
  return `19${String(Date.now()).slice(-13).padStart(13, "0")}`;
}

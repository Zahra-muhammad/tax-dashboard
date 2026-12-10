import "server-only";
import type { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { cookies } from "next/headers";
import { cache } from "react";
import type { Role } from "@/lib/auth/permissions";
import { previewEnabled } from "@/lib/env";
import { dubaiToday, type IsoDate } from "@/lib/tax-rules/dates";
import { loadDemoData } from "@/scripts/seed/load";
import { DEMO_USERS } from "@/scripts/seed/users";
import { asViewer, type PreviewTx } from "./queries";

/**
 * Preview mode's database: a real Postgres (PGlite) running in memory inside
 * `npm run dev`. It runs the SAME migrations as Supabase, then loads the SAME
 * fake demo data as `npm run seed`. Nothing is sent anywhere and nothing is
 * saved: restart `npm run dev` and it starts fresh.
 *
 * Building it takes about 10 seconds, once. It is rebuilt when the date
 * changes, so the demo dates stay current.
 */

export type PreviewUserKey = (typeof DEMO_USERS)[number]["key"];

export interface PreviewDb {
  db: PGlite;
  today: IsoDate;
  users: Record<PreviewUserKey, string>;
}

// Kept on globalThis so editing code (hot reload) doesn't rebuild it. It IS rebuilt
// when the day changes or a migration is added or edited (so new tables show up
// without restarting `npm run dev`).
const store = globalThis as typeof globalThis & { __finaptPreviewDb?: { key: string; ready: Promise<PreviewDb> } };

function migrationsSignature(): string {
  const dir = path.join(process.cwd(), "supabase", "migrations");
  return readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((f) => `${f}:${statSync(path.join(dir, f)).mtimeMs}`)
    .join("|");
}

export function previewDb(): Promise<PreviewDb> {
  if (!previewEnabled()) throw new Error("Preview mode is off (Supabase is connected, or this is a production build).");
  const today = dubaiToday();
  const key = `${today}#${migrationsSignature()}`;
  const current = store.__finaptPreviewDb;
  if (current?.key === key) return current.ready;
  if (current) void current.ready.then((p) => p.db.close()).catch(() => undefined);

  const ready = build(today);
  store.__finaptPreviewDb = { key, ready };
  // if building failed, try again on the next page load
  ready.catch(() => {
    if (store.__finaptPreviewDb?.ready === ready) store.__finaptPreviewDb = undefined;
  });
  return ready;
}

async function build(today: IsoDate): Promise<PreviewDb> {
  // Never in a production build: this branch (and PGlite) is left out there.
  if (process.env.NODE_ENV === "production") throw new Error("Preview mode is for `npm run dev` only.");
  const { PGlite } = await import("@electric-sql/pglite");
  const { vector } = await import("@electric-sql/pglite-pgvector");
  const db = new PGlite({ extensions: { vector } });
  const root = process.cwd();

  // The small stand-in for Supabase's own tables (auth.users etc.) that the db tests use too.
  await db.exec(readFileSync(path.join(root, "tests", "db", "supabase-shim.sql"), "utf8"));
  const dir = path.join(root, "supabase", "migrations");
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(path.join(dir, file), "utf8"));
  }

  // The 5 demo logins. A database trigger creates each one's profile.
  const users = {} as Record<PreviewUserKey, string>;
  for (const u of DEMO_USERS) {
    const res = await db.query<{ id: string }>(
      `insert into auth.users (email, raw_app_meta_data, raw_user_meta_data)
       values ($1, jsonb_build_object('role', $2::text), jsonb_build_object('full_name', $3::text)) returning id`,
      [u.email, u.role, u.fullName],
    );
    const id = res.rows[0]?.id;
    if (!id) throw new Error(`Preview: could not create ${u.email}`);
    users[u.key] = id;
  }

  await loadDemoData(db, { admin: users.admin, head: users.head, staff: [users.staff1, users.staff2, users.staff3] }, today);
  return { db, today, users };
}

// ------------------------------------------------------------------ viewer

export const PREVIEW_AS_COOKIE = "fa_preview_as";
const DEFAULT_VIEWER: PreviewUserKey = "head";

export function isPreviewUserKey(v: unknown): v is PreviewUserKey {
  return typeof v === "string" && DEMO_USERS.some((u) => u.key === v);
}

export interface PreviewViewer {
  key: PreviewUserKey;
  id: string;
  full_name: string;
  role: Role;
}

/** Whose eyes the preview shows the app through (picked in the preview bar). */
export const previewViewer = cache(async (): Promise<PreviewViewer & { p: PreviewDb }> => {
  const p = await previewDb();
  const picked = (await cookies()).get(PREVIEW_AS_COOKIE)?.value;
  const key = isPreviewUserKey(picked) ? picked : DEFAULT_VIEWER;
  const u = DEMO_USERS.find((x) => x.key === key) ?? DEMO_USERS[0];
  if (!u) throw new Error("Preview: no demo users");
  return { key: u.key, id: p.users[u.key], full_name: u.fullName, role: u.role, p };
});

/** Reads the demo data as the current viewer (Row Level Security applies). */
export async function previewRead<T>(fn: (tx: PreviewTx, viewer: PreviewViewer, today: IsoDate) => Promise<T>): Promise<T> {
  const v = await previewViewer();
  return asViewer(v.p.db, v.id, (tx) => fn(tx, v, v.p.today));
}

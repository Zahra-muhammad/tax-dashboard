/**
 * FinApt's own backup: every table, the staff logins and every uploaded file, in one folder on
 * this computer (README "Backups and restore"). `npm run backup` makes one and
 * `npm run backup:restore` puts one into a new, empty Supabase project.
 *
 * - The database is only READ, at one single moment, in a read-only transaction.
 * - Every value is kept as the exact text Postgres gives for it, so nothing is rounded or lost.
 * - The manifest keeps a fingerprint of every table and file. A restore works them out again and
 *   stops if one is different.
 * - A copy holds client identity numbers and documents: it's refused inside a Git folder.
 */
import { createHash } from "node:crypto";
import { copyFileSync, createReadStream, createWriteStream, existsSync, linkSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { once } from "node:events";
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import type { SqlClient } from "../../lib/db/sql";

export interface TableCopy {
  schema: string;
  table: string;
  columns: string[];
  rows: number;
  /** the same rows give the same fingerprint, in any order */
  fingerprint: string;
}

export interface StoredFile {
  bucket: string;
  path: string;
  size: number | null;
  type: string | null;
}

export interface FileCopy extends StoredFile {
  /** where it is inside the backup folder, with "/" */
  savedAs: string;
  sha256: string;
}

export interface Manifest {
  format: 1;
  project: string;
  kind: string;
  takenAt: string;
  /** the migrations the database had, or null where there is no list (tests) */
  migrations: string[] | null;
  tables: TableCopy[];
  files: FileCopy[];
  /** files that are on Supabase's list but couldn't be downloaded */
  missingFiles: { path: string; reason: string }[];
}

/** Supabase's own tables we need as well: the staff logins (with their scrambled passwords). */
const LOGIN_TABLES = ["users", "identities"];
const PAGE = 200;

// --- names and folders ---------------------------------------------------------------------------

const ident = (name: string) => `"${name.replaceAll('"', '""')}"`;
const literal = (text: string) => `'${text.replaceAll("'", "''")}'`;
const tableFile = (t: { schema: string; table: string }) => path.join("data", `${t.schema}.${t.table}.jsonl`);

/** The folder all copies go in: FINAPT_BACKUP_DIR, or "FinApt backups" in Documents. */
export function backupRoot(): string {
  return path.resolve(process.env.FINAPT_BACKUP_DIR?.trim() || path.join(os.homedir(), "Documents", "FinApt backups"));
}

/** The Git folder this one is inside, or null. A backup there could end up on GitHub. */
export function gitFolderAround(folder: string): string | null {
  let at = path.resolve(folder);
  for (;;) {
    if (existsSync(path.join(at, ".git"))) return at;
    const up = path.dirname(at);
    if (up === at) return null;
    at = up;
  }
}

/**
 * Where a stored file goes inside the backup. Names come from uploads, so nothing in them may
 * leave the folder ("..") or be a name Windows can't write.
 */
export function safeFilePath(bucket: string, storedPath: string, used: Set<string>): string {
  const parts = [bucket, ...storedPath.split("/")].map((part) => {
    const clean = part.replace(/[<>:"|?*\\\u0000-\u001f]/g, "_").replace(/[. ]+$/, "_");
    return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(clean) || clean === "" ? `_${clean}` : clean;
  });
  const wanted = parts.join("/");
  let name = wanted;
  // Windows sees "A.pdf" and "a.pdf" as the same file
  for (let i = 2; used.has(name.toLowerCase()); i++) {
    const ext = path.posix.extname(wanted);
    name = `${wanted.slice(0, wanted.length - ext.length)} (${i})${ext}`;
  }
  used.add(name.toLowerCase());
  return `files/${name}`;
}

/** Finished copies in the folder, newest first. Half-made ones have no manifest, so they don't count. */
export function listBackups(root: string): { name: string; folder: string; manifest: Manifest }[] {
  if (!existsSync(root)) return [];
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(path.join(root, entry.name, "manifest.json")))
    .map((entry) => ({ name: entry.name, folder: path.join(root, entry.name), manifest: readManifest(path.join(root, entry.name)) }))
    .sort((a, b) => b.manifest.takenAt.localeCompare(a.manifest.takenAt));
}

export function readManifest(folder: string): Manifest {
  const manifest = JSON.parse(readFileSync(path.join(folder, "manifest.json"), "utf8")) as Manifest;
  if (manifest.format !== 1) throw new Error(`${folder} was made by another version of the backup command.`);
  return manifest;
}

export function writeManifest(folder: string, manifest: Manifest): void {
  writeFileSync(path.join(folder, "manifest.json"), JSON.stringify(manifest, null, 1));
}

/** Gives the folder its final name. Virus scanners on Windows can hold a new folder for a moment. */
export async function renameFolder(from: string, to: string): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      renameSync(from, to);
      return;
    } catch (error) {
      if (attempt === 10) throw error;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
}

// --- reading the database ------------------------------------------------------------------------

interface Column {
  name: string;
  type: string;
}

/** Every public table and the login tables, with their columns (not the ones Postgres works out itself). */
async function readTables(sql: SqlClient): Promise<Map<string, { schema: string; table: string; columns: Column[] }>> {
  const { rows } = await sql.query<{ schema: string; table: string; column: string; type: string }>(
    `select n.nspname::text as schema, c.relname::text as "table", a.attname::text as "column",
            format_type(a.atttypid, a.atttypmod) as type
       from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
       join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped and a.attgenerated = ''
      where c.relkind in ('r', 'p') and not c.relispartition
        and (n.nspname = 'public' or (n.nspname = 'auth' and c.relname = any($1::text[])))
      order by 1, 2, a.attnum`,
    [LOGIN_TABLES],
  );
  const tables = new Map<string, { schema: string; table: string; columns: Column[] }>();
  for (const row of rows) {
    const key = `${row.schema}.${row.table}`;
    const table = tables.get(key) ?? { schema: row.schema, table: row.table, columns: [] };
    table.columns.push({ name: row.column, type: row.type });
    tables.set(key, table);
  }
  return tables;
}

async function readMigrations(sql: SqlClient): Promise<string[] | null> {
  const found = await sql.query<{ t: string | null }>(`select to_regclass('supabase_migrations.schema_migrations')::text as t`);
  if (!found.rows[0]?.t) return null;
  return (await sql.query<{ version: string }>(`select version from supabase_migrations.schema_migrations order by version`)).rows.map((r) => r.version);
}

/** Hands over a table's rows as one line of JSON each, every value as Postgres' own text. */
async function eachRow(sql: SqlClient, t: { schema: string; table: string; columns: string[] }, onRow: (line: string) => void | Promise<void>): Promise<void> {
  const names = t.columns.map(literal).join(", ");
  const values = t.columns.map((c) => `t.${ident(c)}::text`).join(", ");
  await sql.query(
    `declare backup_rows no scroll cursor for
     select json_object(array[${names}]::text[], array[${values}]::text[])::text as line from ${ident(t.schema)}.${ident(t.table)} t`,
  );
  for (;;) {
    const { rows } = await sql.query<{ line: string }>(`fetch ${PAGE} from backup_rows`);
    for (const row of rows) await onRow(row.line);
    if (rows.length < PAGE) break;
  }
  await sql.query("close backup_rows");
}

const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");
const fingerprintOf = (lineHashes: string[]) => sha256(lineHashes.sort().join("\n"));

/** Dates as text must read the same at both ends; a hidden row must be an error, never a gap. */
async function sameTextEverywhere(sql: SqlClient): Promise<void> {
  await sql.query("set local time zone 'UTC'");
  await sql.query("set local datestyle = 'ISO, YMD'");
  await sql.query("set local intervalstyle = 'postgres'");
  await sql.query("set local row_security = off");
}

/** Saves every table as it is at one single moment, and the list of uploaded files at that moment. */
export async function saveDatabase(sql: SqlClient, folder: string): Promise<{ tables: TableCopy[]; stored: StoredFile[]; migrations: string[] | null }> {
  mkdirSync(path.join(folder, "data"), { recursive: true });
  await sql.query("begin transaction isolation level repeatable read read only");
  try {
    await sameTextEverywhere(sql);
    const migrations = await readMigrations(sql);
    const tables: TableCopy[] = [];
    for (const found of (await readTables(sql)).values()) {
      const t = { schema: found.schema, table: found.table, columns: found.columns.map((c) => c.name) };
      const hashes: string[] = [];
      const out = createWriteStream(path.join(folder, tableFile(t)), { encoding: "utf8" });
      const written = once(out, "finish"); // also fails when the disk is full
      written.catch(() => undefined);
      await eachRow(sql, t, async (line) => {
        hashes.push(sha256(line));
        if (!out.write(`${line}\n`)) await Promise.race([once(out, "drain"), written]);
      });
      out.end();
      await written;
      tables.push({ ...t, rows: hashes.length, fingerprint: fingerprintOf(hashes) });
    }
    const { rows: stored } = await sql.query<{ bucket: string; path: string; size: string | null; type: string | null }>(
      `select bucket_id as bucket, name as path, metadata ->> 'size' as size, metadata ->> 'mimetype' as type
         from storage.objects where name not like '%/.emptyFolderPlaceholder' order by bucket_id, name`,
    );
    return { tables, migrations, stored: stored.map((f) => ({ ...f, size: f.size === null ? null : Number(f.size) })) };
  } finally {
    await sql.query("rollback");
  }
}

// --- the uploaded files --------------------------------------------------------------------------

export type Download = (file: StoredFile) => Promise<Uint8Array>;

/**
 * Puts every uploaded file in the folder. Stored files never change in the app, so one that the
 * last copy already has isn't downloaded again: it's linked (or copied, where a disk can't link).
 * Every backup folder is complete on its own, so old ones can be removed or moved freely.
 */
export async function saveFiles(
  stored: readonly StoredFile[],
  folder: string,
  download: Download,
  last?: { folder: string; manifest: Manifest },
): Promise<{ files: FileCopy[]; missingFiles: Manifest["missingFiles"]; downloaded: number }> {
  const key = (f: StoredFile) => `${f.bucket}\n${f.path}\n${f.size}`;
  const before = new Map((last?.manifest.files ?? []).map((f) => [key(f), f]));
  const used = new Set<string>();
  const jobs = stored.map((file) => ({ file, savedAs: safeFilePath(file.bucket, file.path, used) }));
  const files: FileCopy[] = [];
  const missingFiles: Manifest["missingFiles"] = [];
  let downloaded = 0;

  const save = async ({ file, savedAs }: (typeof jobs)[number]) => {
    const target = path.join(folder, savedAs);
    mkdirSync(path.dirname(target), { recursive: true });
    const old = before.get(key(file));
    const oldPath = old && last ? path.join(last.folder, old.savedAs) : null;
    if (old && oldPath && existsSync(oldPath) && sha256(readFileSync(oldPath)) === old.sha256) {
      try {
        linkSync(oldPath, target);
      } catch {
        copyFileSync(oldPath, target);
      }
      files.push({ ...file, savedAs, sha256: old.sha256 });
      return;
    }
    let reason = "";
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const data = await download(file);
        if (file.size !== null && data.byteLength !== file.size) throw new Error(`only ${data.byteLength} of ${file.size} bytes arrived`);
        writeFileSync(target, data);
        files.push({ ...file, savedAs, sha256: sha256(data) });
        downloaded++;
        return;
      } catch (error) {
        reason = error instanceof Error ? error.message : String(error);
      }
    }
    missingFiles.push({ path: file.path, reason });
  };

  const queue = [...jobs];
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (let job = queue.shift(); job; job = queue.shift()) await save(job);
    }),
  );
  files.sort((a, b) => a.savedAs.localeCompare(b.savedAs));
  return { files, missingFiles, downloaded };
}

/** The files in a backup folder that are gone or changed since it was made. */
export function damagedFiles(folder: string, manifest: Manifest): string[] {
  return manifest.files
    .filter((f) => {
      const at = path.join(folder, f.savedAs);
      return !existsSync(at) || sha256(readFileSync(at)) !== f.sha256;
    })
    .map((f) => f.savedAs);
}

// --- putting a copy back -------------------------------------------------------------------------

export class CannotRestore extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CannotRestore";
  }
}

/** Only ever into a project nobody uses yet: no logins and no work. */
export async function requireEmptyProject(sql: SqlClient): Promise<void> {
  const { rows } = await sql.query<{ logins: number; clients: number; invoices: number }>(
    `select (select count(*)::int from auth.users) as logins, (select count(*)::int from public.clients) as clients,
            (select count(*)::int from public.invoices) as invoices`,
  );
  const now = rows[0];
  if (!now || now.logins + now.clients + now.invoices > 0) {
    throw new CannotRestore(
      `This project is already in use (${now?.logins ?? "?"} logins, ${now?.clients ?? "?"} clients, ${now?.invoices ?? "?"} invoices). ` +
        "A backup only goes into a new, empty project, so it can never overwrite real work.",
    );
  }
}

/**
 * Puts the copy's tables into an empty project that has the same migrations. All or nothing: the
 * rows the migrations made (rules, services, settings) are replaced by the copy's, then every
 * table is read back and compared with the copy before anything is kept.
 *
 * Triggers are off while it runs (session_replication_role, as in Supabase's own restore guide):
 * otherwise every row would write to the audit log and create notifications again.
 */
export async function restoreDatabase(sql: SqlClient, folder: string, manifest: Manifest): Promise<{ tables: number; rows: number; notes: string[] }> {
  const notes: string[] = [];
  let restored = 0;
  await sql.query("begin");
  try {
    await sameTextEverywhere(sql);
    await requireEmptyProject(sql);
    const migrations = await readMigrations(sql);
    if (migrations && manifest.migrations && migrations.join() !== manifest.migrations.join()) {
      throw new CannotRestore(
        `The copy was made with ${manifest.migrations.length} migrations (the last is ${manifest.migrations.at(-1)}) and this project has ${migrations.length} ` +
          `(the last is ${migrations.at(-1)}). Use a new project with exactly the copy's migrations, restore, and push the newer ones afterwards.`,
      );
    }
    const target = await readTables(sql);
    const copied = new Set(manifest.tables.map((t) => `${t.schema}.${t.table}`));
    const extra = [...target.values()].filter((t) => t.schema === "public" && !copied.has(`public.${t.table}`)).map((t) => t.table);
    if (extra.length > 0) throw new CannotRestore(`This project has tables the copy doesn't: ${extra.join(", ")}.`);

    await sql.query("set local session_replication_role = replica");
    for (const t of manifest.tables) if (t.schema === "public" && target.has(`public.${t.table}`)) await sql.query(`delete from public.${ident(t.table)}`);

    for (const t of manifest.tables) {
      const name = `${t.schema}.${t.table}`;
      const types = new Map(target.get(name)?.columns.map((c) => [c.name, c.type]));
      const columns = t.columns.filter((c) => types.has(c));
      const missing = t.columns.filter((c) => !types.has(c));
      if (missing.length > 0) {
        const what = types.size === 0 ? `the table ${name}` : `${name}: ${missing.join(", ")}`;
        if (t.schema === "public") throw new CannotRestore(`This project doesn't have ${what}.`);
        notes.push(`Not in this database, so left out: ${what}`);
        if (types.size === 0) continue;
      }

      const insert = async (lines: string[]) => {
        if (lines.length === 0) return;
        await sql.query(
          `insert into ${ident(t.schema)}.${ident(t.table)} (${columns.map(ident).join(", ")}) overriding system value
           select ${columns.map((c) => `(r ->> ${literal(c)})::${types.get(c)}`).join(", ")} from json_array_elements($1::json) r`,
          [`[${lines.join(",")}]`],
        );
        restored += lines.length;
      };
      let batch: string[] = [];
      let length = 0;
      for await (const line of createInterface({ input: createReadStream(path.join(folder, tableFile(t)), "utf8"), crlfDelay: Infinity })) {
        if (line === "") continue;
        batch.push(line);
        length += line.length;
        if (batch.length >= PAGE || length > 4_000_000) {
          await insert(batch);
          batch = [];
          length = 0;
        }
      }
      await insert(batch);

      const hashes: string[] = [];
      await eachRow(sql, { ...t, columns }, (line) => void hashes.push(sha256(line)));
      const same = missing.length > 0 ? hashes.length === t.rows : fingerprintOf(hashes) === t.fingerprint;
      if (!same) throw new CannotRestore(`${name} isn't the same as in the copy (${hashes.length} rows, the copy has ${t.rows}).`);
    }
    await sql.query("commit");
  } catch (error) {
    await sql.query("rollback");
    throw error;
  }
  return { tables: manifest.tables.length, rows: restored, notes };
}

/**
 * A practice restore: builds an empty database in this computer's memory from the migrations the
 * copy was made with, puts the copy in and compares every table. Nothing is sent anywhere.
 */
export async function practiceRestore(folder: string, manifest: Manifest, repo = process.cwd()): Promise<{ tables: number; rows: number }> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { vector } = await import("@electric-sql/pglite-pgvector");
  const db = new PGlite({ extensions: { vector } });
  try {
    await db.exec(readFileSync(path.join(repo, "tests", "db", "supabase-shim.sql"), "utf8"));
    const dir = path.join(repo, "supabase", "migrations");
    const all = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
    const version = (file: string) => file.split("_")[0] ?? file;
    const lost = (manifest.migrations ?? []).filter((v) => !all.some((f) => version(f) === v));
    if (lost.length > 0) throw new CannotRestore(`These migrations are in the copy but not in supabase/migrations: ${lost.join(", ")}.`);
    for (const file of all) {
      if (manifest.migrations && !manifest.migrations.includes(version(file))) continue;
      await db.exec(readFileSync(path.join(dir, file), "utf8"));
    }
    return await restoreDatabase(db, folder, manifest);
  } finally {
    await db.close();
  }
}

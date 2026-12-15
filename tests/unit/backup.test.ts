import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { damagedFiles, gitFolderAround, listBackups, safeFilePath, saveFiles, writeManifest, type Manifest, type StoredFile } from "../../scripts/lib/backup";

let root: string;
beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), "finapt-backup-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const file = (name: string, text: string): StoredFile => ({ bucket: "client-documents", path: name, size: Buffer.byteLength(text), type: "application/pdf" });
const manifestOf = (files: Manifest["files"], takenAt = "2026-12-11T10:00:00.000Z"): Manifest => ({
  format: 1, project: "abc", kind: "live", takenAt, migrations: [], tables: [], files, missingFiles: [],
});

describe("where a backup puts an uploaded file", () => {
  it("never leaves the backup folder, whatever the file is called", () => {
    for (const bad of ["../../evil.pdf", "a/../../b.pdf", "..\\..\\evil.pdf", "C:/Windows/x.pdf", "/etc/passwd"]) {
      const at = path.resolve(root, safeFilePath("client-documents", bad, new Set()));
      expect(at.startsWith(path.join(root, "files", "client-documents") + path.sep), bad).toBe(true);
    }
  });

  it("uses names Windows can write, and never the same one twice", () => {
    const used = new Set<string>();
    expect(safeFilePath("b", "x/CON.pdf", used)).toBe("files/b/x/_CON.pdf");
    expect(safeFilePath("b", 'x/a:b?".pdf', used)).toBe("files/b/x/a_b__.pdf");
    expect(safeFilePath("b", "x/Visa.pdf", used)).toBe("files/b/x/Visa.pdf");
    expect(safeFilePath("b", "x/visa.pdf", used)).toBe("files/b/x/visa (2).pdf");
  });
});

describe("saving the uploaded files", () => {
  it("downloads only what the last copy doesn't have, and each copy is complete", async () => {
    const download = vi.fn(async (f: StoredFile) => Buffer.from(f.path.includes("licence") ? "licence" : "passport"));
    const first = path.join(root, "1");
    const one = await saveFiles([file("c/passport.pdf", "passport")], first, download);
    expect(one.downloaded).toBe(1);

    const second = path.join(root, "2");
    const two = await saveFiles([file("c/passport.pdf", "passport"), file("c/licence.pdf", "licence")], second, download, { folder: first, manifest: manifestOf(one.files) });
    expect(two.downloaded).toBe(1);
    expect(download).toHaveBeenCalledTimes(2);
    rmSync(first, { recursive: true }); // removing the old copy doesn't touch the new one
    expect(readFileSync(path.join(second, "files/client-documents/c/passport.pdf"), "utf8")).toBe("passport");
    expect(damagedFiles(second, manifestOf(two.files))).toEqual([]);
  });

  it("downloads a file again when the old copy of it was changed", async () => {
    const download = vi.fn(async () => Buffer.from("passport"));
    const first = path.join(root, "1");
    const one = await saveFiles([file("c/passport.pdf", "passport")], first, download);
    writeFileSync(path.join(first, "files/client-documents/c/passport.pdf"), "tampered");
    expect(damagedFiles(first, manifestOf(one.files))).toEqual(["files/client-documents/c/passport.pdf"]);
    const two = await saveFiles([file("c/passport.pdf", "passport")], path.join(root, "2"), download, { folder: first, manifest: manifestOf(one.files) });
    expect(two.downloaded).toBe(1);
  });

  it("says which files it couldn't save, after 3 tries, and goes on with the others", async () => {
    const download = vi.fn(async (f: StoredFile) => {
      if (f.path === "c/gone.pdf") throw new Error("Object not found");
      return Buffer.from(f.path === "c/cut.pdf" ? "hal" : "ok");
    });
    const result = await saveFiles([file("c/gone.pdf", "xx"), file("c/cut.pdf", "half"), file("c/ok.pdf", "ok")], path.join(root, "1"), download);
    expect(result.files.map((f) => f.path)).toEqual(["c/ok.pdf"]);
    expect(result.missingFiles).toEqual(expect.arrayContaining([
      { path: "c/gone.pdf", reason: "Object not found" },
      { path: "c/cut.pdf", reason: "only 3 of 4 bytes arrived" },
    ]));
    expect(download).toHaveBeenCalledTimes(7);
  });
});

describe("the backup folder", () => {
  it("knows when it is inside a Git folder", () => {
    expect(gitFolderAround(process.cwd())).not.toBeNull();
    mkdirSync(path.join(root, "repo", ".git"), { recursive: true });
    expect(gitFolderAround(path.join(root, "repo", "a", "backups"))).toBe(path.join(root, "repo"));
  });

  it("lists finished copies only, newest first", () => {
    for (const [name, at] of [["a", "2026-12-10T10:00:00.000Z"], ["b", "2026-12-11T10:00:00.000Z"]] as const) {
      mkdirSync(path.join(root, name));
      writeManifest(path.join(root, name), manifestOf([], at));
    }
    mkdirSync(path.join(root, "c (not finished)"));
    expect(listBackups(root).map((b) => b.name)).toEqual(["b", "a"]);
    expect(listBackups(path.join(root, "nowhere"))).toEqual([]);
    expect(statSync(root).isDirectory()).toBe(true);
  });
});

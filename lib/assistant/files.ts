/** The guide and the checklist as files in the project (docs/assistant-guide/*.md). Server and scripts only. */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { parseChecklist, parseGuide, type Doc, type GuidePage } from "./knowledge";

export async function readGuideFiles(root = process.cwd()): Promise<GuidePage[]> {
  const dir = path.join(root, "docs", "assistant-guide");
  const files = (await readdir(dir)).filter((f) => f.endsWith(".md") && f.toLowerCase() !== "readme.md").sort();
  return Promise.all(files.map(async (f) => parseGuide(f, await readFile(path.join(dir, f), "utf8"))));
}

export async function readChecklistFile(root = process.cwd()): Promise<Doc[]> {
  return parseChecklist(await readFile(path.join(root, "GO_LIVE_CHECKLIST.md"), "utf8"));
}

/**
 * Section 5A (data protection) asks for two things in the README:
 *   "Turn on Supabase backups (point-in-time recovery) and document how to restore."
 *   "The hosting region is a management decision; put it in the README as a question for FinApt management."
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const readme = readFileSync(path.join(__dirname, "..", "..", "README.md"), "utf8");
const section = (heading: RegExp) => {
  const start = readme.search(heading);
  if (start < 0) return "";
  const rest = readme.slice(start + 1);
  const next = rest.search(/\n#{2,3} /);
  return next < 0 ? rest : rest.slice(0, next);
};

describe("the README", () => {
  it("says how to turn on point-in-time backups and how to restore", () => {
    const backups = section(/\n### Backups and restore/);
    expect(backups).toMatch(/point-in-time recovery/i);
    expect(backups).toMatch(/To restore:/);
  });

  it("asks FinApt management where client data may be hosted (the Supabase region)", () => {
    const questions = section(/\n## \d+\. Questions for FinApt management/);
    expect(questions).toMatch(/Hosting region/);
    expect(questions).toMatch(/Supabase project region/);
  });
});

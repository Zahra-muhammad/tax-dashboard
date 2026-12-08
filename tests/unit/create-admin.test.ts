import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { adminInputProblems, parseAdminArgs } from "../../scripts/lib/admin-input";
import { createPrompter, readAnswersFromPipe } from "../../scripts/lib/admin-prompt";

const good = { email: "sara@finapt.example", fullName: "Sara Malik", password: "Strong-Pass-2026!", confirm: "Strong-Pass-2026!" };

describe("npm run create-admin: checking the answers", () => {
  it("accepts a valid email, name and strong password", () => {
    expect(adminInputProblems(good)).toEqual({});
  });

  it("refuses a bad email and a missing name", () => {
    const p = adminInputProblems({ ...good, email: "not-an-email", fullName: " " });
    expect(p.email).toBeDefined();
    expect(p.fullName).toBeDefined();
  });

  it("refuses a weak password (the same policy as the login screen)", () => {
    expect(adminInputProblems({ ...good, password: "short", confirm: "short" }).password?.length).toBeGreaterThan(0);
  });

  it("refuses when the two passwords don't match", () => {
    expect(adminInputProblems({ ...good, confirm: "Strong-Pass-2026?" }).password).toContain("The two passwords don't match.");
  });
});

describe("npm run create-admin: command line", () => {
  it("knows --dry-run (baked into npm run create-admin:check)", () => {
    expect(parseAdminArgs(["--dry-run"])).toEqual({ dryRun: true, passwordOnCommandLine: false });
    expect(parseAdminArgs([])).toEqual({ dryRun: false, passwordOnCommandLine: false });
  });

  it("notices a password typed on the command line (the script then refuses)", () => {
    expect(parseAdminArgs(["--password", "x"]).passwordOnCommandLine).toBe(true);
    expect(parseAdminArgs(["--password=x"]).passwordOnCommandLine).toBe(true);
  });

  it("the check script really passes --dry-run (it can't be lost in PowerShell)", async () => {
    const { readFileSync } = await import("node:fs");
    const pkg = JSON.parse(readFileSync("package.json", "utf8")) as { scripts: Record<string, string> };
    expect(pkg.scripts["create-admin:check"]).toBe("tsx scripts/create-admin.ts --dry-run");
  });
});

/** A fake keyboard and screen. */
function terminal() {
  const keyboard = new PassThrough();
  const screen = new PassThrough();
  let shown = "";
  screen.on("data", (c: Buffer) => (shown += c.toString("utf8")));
  const type = (text: string) => {
    for (const ch of text) keyboard.write(ch); // one key at a time, like a person
  };
  return { keyboard, screen, type, shown: () => shown };
}

describe("npm run create-admin: the prompts", () => {
  it("shows what is typed for the email, and NOTHING for the password", async () => {
    const t = terminal();
    const p = createPrompter(t.keyboard, t.screen, () => undefined);
    const email = p.ask("Email: ");
    t.type("sara@finapt.example\r");
    expect(await email).toBe("sara@finapt.example");

    const pw = p.askHidden("Password: ");
    t.type("Very-Secret-2026!\r");
    expect(await pw).toBe("Very-Secret-2026!");

    const again = p.askHidden("Type it again: ");
    t.type("Very-Secret-2026!\r");
    expect(await again).toBe("Very-Secret-2026!");
    p.close();

    expect(t.shown()).toContain("sara@finapt.example");
    expect(t.shown()).toContain("Password: ");
    expect(t.shown()).toContain("Type it again: ");
    expect(t.shown()).not.toContain("Very-Secret");
    expect(t.shown()).not.toMatch(/\*{3}/); // not even stars
  });

  it("handles Backspace while typing the hidden password", async () => {
    const t = terminal();
    const p = createPrompter(t.keyboard, t.screen, () => undefined);
    const pw = p.askHidden("Password: ");
    t.type("Strong-Pass-2026!X\x7f\r"); // typed an extra X, then Backspace
    expect(await pw).toBe("Strong-Pass-2026!");
    p.close();
  });

  it("can't bring the password back with the arrow keys at the next prompt", async () => {
    const t = terminal();
    const p = createPrompter(t.keyboard, t.screen, () => undefined);
    const pw = p.askHidden("Password: ");
    t.type("Very-Secret-2026!\r");
    await pw;
    const next = p.ask("Email: ");
    t.type("\x1b[A\r"); // the Up arrow, then Enter
    expect(await next).toBe("");
    p.close();
    expect(t.shown()).not.toContain("Very-Secret");
  });

  it("Ctrl+C stops it", async () => {
    const t = terminal();
    let cancelled = false;
    const p = createPrompter(t.keyboard, t.screen, () => (cancelled = true));
    void p.askHidden("Password: ");
    t.type("abc\x03");
    await new Promise((r) => setTimeout(r, 10));
    expect(cancelled).toBe(true);
    p.close();
  });
});

describe("npm run create-admin: answers piped in", () => {
  it("reads three lines (email, name, password) without the CR LF that PowerShell adds", async () => {
    const input = new PassThrough();
    const read = readAnswersFromPipe(input);
    input.end("sara@finapt.example\r\nSara Malik\r\nStrong-Pass-2026!\r\n");
    expect(await read).toEqual({ email: "sara@finapt.example", fullName: "Sara Malik", password: "Strong-Pass-2026!" });
  });

  it("ignores a byte-order mark at the start", async () => {
    const input = new PassThrough();
    const read = readAnswersFromPipe(input);
    input.end("﻿a@b.ae\nA B\nStrong-Pass-2026!\n");
    expect((await read).email).toBe("a@b.ae");
  });

  it("keeps spaces inside the password exactly", async () => {
    const input = new PassThrough();
    const read = readAnswersFromPipe(input);
    input.end("a@b.ae\nA B\n Strong Pass 2026! \n");
    expect((await read).password).toBe(" Strong Pass 2026! ");
  });
});

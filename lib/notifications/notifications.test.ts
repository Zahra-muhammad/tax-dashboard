import { describe, expect, it } from "vitest";
import { feedIcon, whenLabel } from "@/components/notifications/look";
import { isoDate } from "@/lib/tax-rules/dates";
import { buildNotificationEmails, type ClaimedNotification } from "./email";
import { badgeText, openLink } from "./types";

const row = (over: Partial<ClaimedNotification>): ClaimedNotification => ({
  notification_id: "00000000-0000-4000-8000-000000000001",
  user_id: "00000000-0000-4000-8000-00000000000a",
  email: "priya@finapt.test",
  full_name: "Priya Nair",
  title: "CT Return: Alpha & Sons LLC assigned to you",
  body: "FY 2025",
  link: "/tasks/1",
  created_at: "2026-12-10T08:00:00Z",
  ...over,
});
const opts = { appUrl: "https://app.test/", companyName: "FinApt Group", live: false };

describe("notification emails", () => {
  it("one email per person, with links into the app; held while EMAIL_LIVE is off", () => {
    const emails = buildNotificationEmails(
      [row({}), row({ notification_id: "00000000-0000-4000-8000-000000000002", title: "Second" }), row({ user_id: "00000000-0000-4000-8000-00000000000b", email: "y@finapt.test", full_name: "Yousef" })],
      opts,
    );
    expect(emails).toHaveLength(2);
    expect(emails[0]).toMatchObject({ to_addresses: ["priya@finapt.test"], subject: "2 updates in FinApt Tax", status: "held" });
    expect(emails[0]?.html).toContain('href="https://app.test/tasks/1"');
    expect(emails[1]?.subject).toBe("CT Return: Alpha & Sons LLC assigned to you");
    expect(buildNotificationEmails([row({})], { ...opts, live: true })[0]?.status).toBe("queued");
  });

  it("a name can't inject HTML or an outside link", () => {
    const html = buildNotificationEmails([row({ title: "<img src=x>", link: "//evil.test" })], opts)[0]?.html ?? "";
    expect(html).toContain("&lt;img src=x&gt;");
    expect(html).not.toContain("evil.test");
  });
});

describe("opening a notification", () => {
  it("only opens pages inside the app that the person may see", () => {
    expect(openLink("/tasks/1", "staff")).toBe("/tasks/1");
    expect(openLink("/settings/rules", "staff")).toBeNull();
    expect(openLink("/settings/rules", "head")).toBe("/settings/rules");
    expect(openLink("https://evil.test", "admin")).toBeNull();
    expect(openLink("//evil.test", "admin")).toBeNull();
    expect(openLink(null, "admin")).toBeNull();
  });

  it("shows plain dates and a small badge", () => {
    const today = isoDate("2026-12-10");
    expect(whenLabel("2026-12-10T10:05:00Z", today)).toBe("Today, 14:05");
    expect(whenLabel("2026-12-09T10:05:00Z", today)).toBe("Yesterday, 14:05");
    expect(whenLabel("2026-09-01T10:05:00Z", today)).toBe("1 Sep 2026, 14:05");
    expect(badgeText(7)).toBe("7");
    expect(badgeText(240)).toBe("99+");
    expect(feedIcon("approval_needed").glyph).toBe("?");
    expect(feedIcon("proposal_rejected").glyph).toBe("!");
  });
});

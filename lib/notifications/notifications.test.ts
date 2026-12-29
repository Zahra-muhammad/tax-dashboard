import { describe, expect, it } from "vitest";
import { feedIcon, whenLabel } from "@/components/notifications/look";
import { taskNoticeName, taskNotices, type NoticeTask } from "./task-notices";
import { isoDate } from "@/lib/tax-rules/dates";
import { buildNotificationEmails, type ClaimedNotification } from "./email";
import { agoLabel, badgeText, openLink } from "./types";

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
const opts = { appUrl: "https://app.test/", companyName: "FinApt Group" };

describe("notification emails", () => {
  it("one email per person, with links into the app, as HTML and plain text", () => {
    const emails = buildNotificationEmails(
      [row({}), row({ notification_id: "00000000-0000-4000-8000-000000000002", title: "Second" }), row({ user_id: "00000000-0000-4000-8000-00000000000b", email: "y@finapt.test", full_name: "Yousef" })],
      opts,
    );
    expect(emails).toHaveLength(2);
    expect(emails[0]).toMatchObject({ to: "priya@finapt.test", subject: "2 updates in FinApt Tax", notificationIds: ["00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002"] });
    expect(emails[0]?.html).toContain('href="https://app.test/tasks/1"');
    expect(emails[0]?.text).toContain("- CT Return: Alpha & Sons LLC assigned to you\n  FY 2025\n  https://app.test/tasks/1");
    expect(emails[0]?.text).toContain("Also email me my notifications");
    expect(emails[1]?.subject).toBe("CT Return: Alpha & Sons LLC assigned to you");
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
    expect(badgeText(9)).toBe("9");
    expect(badgeText(10)).toBe("9+");
    expect(badgeText(240)).toBe("9+");
    expect(feedIcon("approval_needed").glyph).toBe("?");
    expect(feedIcon("proposal_rejected").glyph).toBe("!");
  });
});

describe("how long ago, in the bell", () => {
  it("minutes, hours, days, then the Dubai date", () => {
    const now = Date.parse("2026-12-29T10:00:00Z");
    expect(agoLabel("2026-12-29T09:59:40Z", now)).toBe("just now");
    expect(agoLabel("2026-12-29T09:55:00Z", now)).toBe("5m ago");
    expect(agoLabel("2026-12-29T08:00:00Z", now)).toBe("2h ago");
    expect(agoLabel("2026-12-26T10:00:00Z", now)).toBe("3d ago");
    // 20:30 UTC on 1 Dec is already 2 Dec in Dubai
    expect(agoLabel("2026-12-01T20:30:00Z", now)).toBe("2 Dec 2026");
  });
});

describe("due soon and overdue notices", () => {
  const today = isoDate("2026-12-29");
  const active = new Set(["sara", "head", "omar", "owner"]);
  const opts = { heads: ["head"], active };
  const task = (over: Partial<NoticeTask>): NoticeTask => ({
    id: "t1",
    name: taskNoticeName("VAT Return", "Q4 2026"),
    client: "Demo Trading LLC",
    assigneeId: "sara",
    ownerId: "owner",
    assignedBy: "omar",
    finishBy: null,
    legal: null,
    ...over,
  });
  const titles = (t: NoticeTask) => taskNotices(t, today, opts).map((n) => `${n.recipient}: ${n.title}`);

  it("no finish-by date: the legal deadline; due soon = today and the next 2 days", () => {
    expect(titles(task({ legal: isoDate("2026-12-31") }))).toEqual(["sara: Due soon (legal deadline): VAT Return Q4 2026 – Demo Trading LLC, due 31 Dec 2026"]);
    expect(titles(task({ legal: isoDate("2026-12-29") }))).toHaveLength(1);
    expect(titles(task({ legal: isoDate("2027-01-01") }))).toEqual([]);
  });

  it("a missed legal deadline: the person, who assigned it and the Head, once each", () => {
    expect(titles(task({ legal: isoDate("2026-12-28") }))).toEqual([
      "sara: Overdue (legal deadline): VAT Return Q4 2026 – Demo Trading LLC, was due 28 Dec 2026",
      "omar: Overdue (legal deadline): VAT Return Q4 2026 – Demo Trading LLC, was due 28 Dec 2026",
      "head: Overdue (legal deadline): VAT Return Q4 2026 – Demo Trading LLC, was due 28 Dec 2026",
    ]);
    // they assigned it to themselves: told once
    expect(titles(task({ legal: isoDate("2026-12-28"), assignedBy: "sara" }))).toHaveLength(2);
  });

  it("the finish-by date counts when there is one; past it, the legal deadline still ahead is shown", () => {
    // finish-by first and still ahead: the legal deadline waits
    expect(titles(task({ finishBy: isoDate("2026-12-30"), legal: isoDate("2026-12-31") }))).toEqual(["sara: Due soon (finish-by): VAT Return Q4 2026 – Demo Trading LLC, due 30 Dec 2026"]);
    // finish-by passed, legal deadline in 5 days: no Head, the person and who assigned it
    expect(titles(task({ finishBy: isoDate("2026-12-27"), legal: isoDate("2027-01-03") }))).toEqual([
      "sara: Overdue (finish-by): VAT Return Q4 2026 – Demo Trading LLC, was due 27 Dec 2026 – legal deadline in 5 days",
      "omar: Overdue (finish-by): VAT Return Q4 2026 – Demo Trading LLC, was due 27 Dec 2026 – legal deadline in 5 days",
    ]);
    // finish-by passed and the legal deadline is close: both speak
    expect(titles(task({ finishBy: isoDate("2026-12-27"), legal: isoDate("2026-12-30"), assignedBy: null }))).toEqual([
      "sara: Overdue (finish-by): VAT Return Q4 2026 – Demo Trading LLC, was due 27 Dec 2026 – legal deadline tomorrow",
      "sara: Due soon (legal deadline): VAT Return Q4 2026 – Demo Trading LLC, due 30 Dec 2026",
    ]);
  });

  it("nobody has it yet: the client's owner; people who can't log in are never told", () => {
    expect(titles(task({ assigneeId: null, legal: isoDate("2026-12-30") }))).toEqual(["owner: Due soon (legal deadline): VAT Return Q4 2026 – Demo Trading LLC, due 30 Dec 2026"]);
    expect(titles(task({ assigneeId: "left", ownerId: null, assignedBy: null, legal: isoDate("2026-12-30") }))).toEqual([]);
  });

  it("each notice has its own key: the same task, kind, date and person never twice; a new date can come again", () => {
    const a = taskNotices(task({ legal: isoDate("2026-12-28") }), today, opts).map((n) => n.dedupeKey);
    expect(new Set(a).size).toBe(a.length);
    expect(a[0]).toBe("task_overdue:t1:legal:2026-12-28:sara");
    const moved = taskNotices(task({ legal: isoDate("2026-12-27") }), today, opts).map((n) => n.dedupeKey);
    expect(moved[0]).toBe("task_overdue:t1:legal:2026-12-27:sara");
  });
});

import { describe, expect, it } from "vitest";
import { chatIdSchema, chatTitle, EARLIER, firstName, listChats } from "@/lib/assistant/chats";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

describe("each person's separate chats", () => {
  it("one line per chat: called after its first question, the latest chat first", () => {
    // as the database gives them: the newest question first
    const rows = [
      { chat: A, question: "and the other one?", created_at: "2026-12-11T09:00:00Z" },
      { chat: B, question: "write a message to Coral Bay", created_at: "2026-12-11T08:00:00Z" },
      { chat: A, question: "what is  overdue?", created_at: "2026-12-10T08:00:00Z" },
    ];
    const list = [
      { id: A, title: "What is overdue?", at: "2026-12-11T09:00:00Z" },
      { id: B, title: "Write a message to Coral Bay", at: "2026-12-11T08:00:00Z" },
    ];
    expect(listChats(rows)).toEqual(list);
    expect(listChats([...rows].reverse())).toEqual(list);
    expect(listChats([])).toEqual([]);
  });

  it("questions from before there were separate chats are one chat", () => {
    const old = (question: string, created_at: string) => ({ chat: null, question, created_at });
    expect(listChats([old("b", "2026-12-09T09:00:00Z"), old("a", "2026-12-08T09:00:00Z")])).toEqual([{ id: EARLIER, title: "Earlier messages", at: "2026-12-09T09:00:00Z" }]);
  });

  it("a long first question is cut at a word", () => {
    const title = chatTitle("please help me write a friendly message to a client about the missing bank statements");
    expect(title).toBe("Please help me write a friendly message to a client about…");
  });

  it("only a real chat id is accepted", () => {
    expect([A, EARLIER, "", "x", "reply->>chat", null].map((id) => chatIdSchema.safeParse(id).success)).toEqual([true, true, false, false, false, false]);
  });

  it("the greeting uses the first name, with a capital", () => {
    expect([firstName("sadaf malik"), firstName("  Priya Nair "), firstName("Sara"), firstName("")]).toEqual(["Sadaf", "Priya", "Sara", ""]);
  });
});

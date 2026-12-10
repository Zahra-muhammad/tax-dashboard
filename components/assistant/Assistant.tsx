"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { cancelAssistantAction, confirmAssistantAction, myChatsAction, openChatAction, removeChatAction, undoAssistantAction } from "@/app/(app)/assistant/actions";
import { gsap, reducedMotion } from "@/components/motion/gsap";
import { cx } from "@/components/ui/basics";
import { Icon, type IconName } from "@/components/ui/icons";
import { ask as askServer } from "@/lib/assistant/ask";
import { chatTitle, EARLIER, type ChatSummary } from "@/lib/assistant/chats";
import type { ChatTurn } from "@/lib/assistant/types";
import { fmtDateTime } from "@/lib/format";
import { Answer, Question } from "./AssistantAnswer";
import { AssistantFace } from "./AssistantFace";

interface Idea {
  icon: IconName;
  label: string;
  /** what is sent, when it isn't the label */
  send?: string;
}
const IDEAS = (lead: boolean): Idea[] => [
  { icon: "idea", label: "What should I do first today?" },
  lead ? { icon: "alert", label: "Is anything overdue, and who has it?" } : { icon: "calendar", label: "Which of my tasks are due this week?" },
  { icon: "edit", label: "Help me write a message" },
  { icon: "message", label: "I’m a bit confused, can you help?" },
];
/** Without Claude it knows set commands; these are the first ones. */
const COMMANDS: Idea[] = [
  { icon: "alert", label: "What’s overdue", send: "What's overdue" },
  { icon: "clients", label: "Find client" },
  { icon: "work", label: "Assign work" },
  { icon: "idea", label: "How do I…" },
];
const WAIT = "One moment…";
const LOST = "The server didn’t answer. Please check your connection and try again.";
const lost = () => ({ error: LOST });
/** The box is ready to type in, except on a phone: there the keyboard would cover the chat. */
const ready = (box: HTMLTextAreaElement | null) => {
  if (!window.matchMedia("(pointer: coarse)").matches) box?.focus({ preventScroll: true });
};

const ROUND = "flex size-9 shrink-0 items-center justify-center rounded-full bg-soft text-ink-2 transition-colors hover:bg-hover";
const PILL = "flex max-w-full items-center gap-2.5 rounded-full bg-card px-4 py-2.5 text-left text-[13px] text-ink shadow-[0_2px_12px_rgba(80,70,120,0.10)] transition-shadow hover:shadow-[0_3px_16px_rgba(80,70,120,0.18)] disabled:opacity-50";

/** "14:05" today, "9 Dec 2026" before. */
function when(at: string): string {
  const [day, time] = fmtDateTime(at).split(", ");
  return (fmtDateTime(new Date().toISOString()).startsWith(`${day},`) ? time : day) ?? "";
}

/**
 * The assistant: a round face at the bottom right of every page, which opens a small chat above
 * it. Each person has their own chats. With Claude it is a conversation; without, it knows set
 * commands. Either way it can prepare a change, but only the Confirm button on a card changes
 * anything. It knows which page you are on, and an answer keeps coming while the chat is closed.
 */
export function Assistant({ name, lead, outsideAi }: { name: string; lead: boolean; outsideAi: boolean }) {
  const router = useRouter();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [listing, setListing] = useState(false);
  const [chats, setChats] = useState<ChatSummary[] | null>(null);
  /** the chat on screen; null = a new one, which gets its id with the first answer */
  const [chat, setChat] = useState<string | null>(null);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [loading, setLoading] = useState(false);
  const [asking, setAsking] = useState<{ screen: number; text: string } | null>(null);
  const [step, setStep] = useState(WAIT);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [pending, start] = useTransition();
  /** goes up when another chat comes on screen, so a late answer never lands in the wrong one */
  const [screen, setScreen] = useState(0);
  const screenNow = useRef(0);
  const box = useRef<HTMLDivElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const face = useRef<HTMLButtonElement>(null);

  const waiting = asking?.screen === screen ? asking.text : null;
  const empty = turns.length === 0 && !waiting && !loading;
  const title = listing ? "Your chats" : (chats?.find((c) => c.id === chat)?.title ?? (turns[0] ? chatTitle(turns[0].question) : waiting ? chatTitle(waiting) : "New chat"));
  const latest = chats?.[0];

  useLayoutEffect(() => {
    if (!open) return;
    ready(input.current);
    if (reducedMotion() || !box.current) return;
    gsap.fromTo(box.current, { opacity: 0, scale: 0.92, transformOrigin: "100% 100%" }, { opacity: 1, scale: 1, duration: 0.2, clearProps: "transform,opacity,transformOrigin" });
  }, [open]);

  useEffect(() => {
    if (!open || listing || !log.current) return;
    const last = end.current?.previousElementSibling as HTMLElement | null | undefined;
    // the greeting, and an answer longer than the chat, show from their top; else the last line
    if (empty) log.current.scrollTop = 0;
    else if (last && last.clientHeight > log.current.clientHeight) log.current.scrollTop = last.offsetTop - log.current.offsetTop;
    else log.current.scrollTop = log.current.scrollHeight;
  }, [turns, waiting, open, listing, empty]);

  const loadChats = async () => {
    const r = await myChatsAction().catch(lost);
    if ("error" in r) setError(r.error);
    else setChats(r.chats);
  };
  const toggle = () => {
    if (!open && chats === null) void loadChats();
    setOpen(!open);
  };
  const close = () => {
    setOpen(false);
    face.current?.focus({ preventScroll: true });
  };

  /** Puts another chat on screen (null = a new one). */
  const show = (id: string | null) => {
    const mine = (screenNow.current += 1);
    setScreen(mine);
    setListing(false);
    setRemoving(null);
    setError(null);
    setChat(id);
    setTurns([]);
    setLoading(id !== null);
    ready(input.current);
    if (id === null) return;
    void openChatAction(id)
      .catch(lost)
      .then((r) => {
        if (screenNow.current !== mine) return;
        setLoading(false);
        if ("error" in r) setError(r.error);
        else setTurns(r.turns);
      });
  };

  const ask = (question: string) => {
    const q = question.trim();
    if (!q || pending || loading) return;
    const mine = screenNow.current;
    setError(null);
    setListing(false);
    setAsking({ screen: mine, text: q });
    setStep(WAIT);
    setText("");
    start(async () => {
      const r = await askServer({ text: q, path, chat }, setStep).catch(lost);
      setAsking(null);
      if ("error" in r) {
        setError(r.error);
        if (screenNow.current === mine) setText(q); // nothing typed is lost
        return;
      }
      const { turn } = r;
      setChats((all) => [{ id: turn.chat, title: all?.find((c) => c.id === turn.chat)?.title ?? chatTitle(turn.question), at: turn.at }, ...(all ?? []).filter((c) => c.id !== turn.chat)]);
      if (screenNow.current !== mine) return; // another chat is on screen now: this one is in the list
      setChat(turn.chat);
      // a card that wasn't confirmed ends when something else is asked
      setTurns((all) => [...all.map((t) => (t.outcome === "proposed" ? { ...t, outcome: "cancelled" as const } : t)), turn]);
      ready(input.current);
    });
  };

  const decide = (run: (id: string) => Promise<{ turn: ChatTurn } | { error: string }>, id: string) =>
    start(async () => {
      setError(null);
      const r = await run(id).catch(lost);
      if ("error" in r) setError(r.error);
      else setTurns((all) => all.map((t) => (t.id === r.turn.id ? r.turn : t)));
      router.refresh(); // the page behind shows the change
    });

  const remove = (id: string) =>
    start(async () => {
      setError(null);
      const r = await removeChatAction(id).catch(lost);
      setRemoving(null);
      if ("error" in r) return setError(r.error);
      setChats((all) => (all ?? []).filter((c) => c.id !== id));
      if (id === chat) {
        show(null);
        setListing(true);
      }
    });

  // on a phone the chat covers the page, so it makes way for the page a link opens
  const follow = () => {
    if (window.matchMedia("(max-width: 1023px)").matches) setOpen(false);
  };

  const atStart = !listing && empty && chat === null;
  const back = () => {
    if (listing) setListing(false);
    else if (atStart) close();
    else show(null);
  };

  return (
    <div className="print:hidden">
      <div
        ref={box}
        hidden={!open}
        role="dialog"
        aria-label="Assistant"
        data-testid="assistant"
        onKeyDown={(e) => {
          if (e.key === "Escape") close();
        }}
        className="fixed right-3 bottom-[84px] z-40 flex h-[min(600px,calc(100dvh-100px))] w-[min(384px,calc(100vw-24px))] flex-col overflow-hidden rounded-[28px] bg-card text-[13px] text-ink shadow-[0_18px_50px_rgba(60,50,110,0.24)] ring-1 ring-line [&[hidden]]:hidden lg:right-7 lg:bottom-[100px] lg:h-[min(600px,calc(100dvh-124px))]"
      >
        <div className="flex items-center gap-3 px-5 pt-5 pb-3">
          <button type="button" onClick={back} className={ROUND}>
            <Icon name="chevronDown" size={17} className={atStart ? undefined : "rotate-90"} />
            <span className="sr-only">{atStart ? "Close the assistant" : listing ? "Back to the chat" : "Back to the start"}</span>
          </button>
          <h2 className="min-w-0 flex-1 truncate bg-linear-to-r from-bot to-bot-pink bg-clip-text text-center text-[15.5px] leading-6 font-medium text-transparent">{title}</h2>
          <button
            type="button"
            onClick={() => {
              if (!listing) void loadChats();
              setListing(!listing);
            }}
            aria-pressed={listing}
            className={ROUND}
          >
            <Icon name="menu" size={17} />
            <span className="sr-only">Your chats</span>
          </button>
        </div>

        {listing ? (
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-2">
            <button type="button" onClick={() => show(null)} className={PILL}>
              <Icon name="plus" size={16} className="shrink-0 text-bot" />
              Start a new chat
            </button>
            {chats === null ? <p className="text-muted">{error ? "" : "Loading your chats…"}</p> : null}
            {chats?.length === 0 ? <p className="text-muted">You have no chats yet.</p> : null}
            <ul className="space-y-1" data-testid="assistant-chats">
              {(chats ?? []).map((c) => (
                <li key={c.id} className={cx("flex items-center gap-1 rounded-[14px] pr-1.5 hover:bg-soft", c.id === chat && "bg-bot-bubble")}>
                  <button type="button" onClick={() => (c.id === chat ? setListing(false) : show(c.id))} aria-current={c.id === chat ? "true" : undefined} className="min-w-0 flex-1 rounded-[14px] px-3 py-2 text-left">
                    <span className="block truncate font-medium">{c.title}</span>
                    <span className="block text-[11.5px] text-muted">{when(c.at)}</span>
                  </button>
                  {removing === c.id ? (
                    <button type="button" autoFocus disabled={pending} onClick={() => remove(c.id)} onBlur={() => setRemoving(null)} className="rounded-full bg-red-bg px-2.5 py-1 text-[12px] font-medium text-red-fg">
                      Remove?
                    </button>
                  ) : (
                    <button type="button" disabled={pending} onClick={() => setRemoving(c.id)} className="flex size-7 items-center justify-center rounded-full text-muted hover:bg-card hover:text-ink">
                      <span aria-hidden className="text-[11px]">
                        ✕
                      </span>
                      <span className="sr-only">Remove “{c.title}”</span>
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <div ref={log} role="log" aria-label="Chat" className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-2">
            {loading ? <p className="text-muted">Loading your chat…</p> : null}
            {empty ? (
              <div className="space-y-6 pt-1">
                <div className="flex items-center gap-4">
                  <span className="flex size-[76px] shrink-0 items-center justify-center rounded-[20px] bg-linear-to-tr from-bot-tile-3 via-bot-tile-2 to-bot-tile-1">
                    <AssistantFace size={58} />
                  </span>
                  <div className="space-y-1">
                    <p className="text-[18px] leading-tight font-semibold">Hi{name ? ` ${name}` : ""}!</p>
                    <p className="text-muted">{outsideAi ? "This is your personal assistant. Ask me anything, even if you’re not sure how to say it." : "This is your personal assistant. I can find and assign work, and explain how things work."}</p>
                  </div>
                </div>
                <div className="flex flex-col items-start gap-2.5">
                  {latest && latest.id !== EARLIER ? (
                    <button type="button" onClick={() => show(latest.id)} className={PILL}>
                      <Icon name="history" size={16} className="shrink-0 text-bot" />
                      <span className="truncate">Continue: {latest.title}</span>
                    </button>
                  ) : null}
                  {(outsideAi ? IDEAS(lead) : COMMANDS).map((i) => (
                    <button key={i.label} type="button" disabled={pending} onClick={() => ask(i.send ?? i.label)} className={PILL}>
                      <Icon name={i.icon} size={16} className="shrink-0 text-muted" />
                      {i.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            {turns.map((t, i) => (
              <div key={t.id} className="space-y-2.5" data-testid="assistant-turn">
                <Question text={t.question} />
                <Answer
                  turn={t}
                  latest={i === turns.length - 1 && !waiting}
                  busy={pending}
                  onAsk={ask}
                  onFollow={follow}
                  onConfirm={() => decide(confirmAssistantAction, t.id)}
                  onCancel={() => decide(cancelAssistantAction, t.id)}
                  onUndo={() => decide(undoAssistantAction, t.id)}
                />
              </div>
            ))}
            {waiting ? (
              <div className="space-y-2.5">
                <Question text={waiting} />
                <p role="status" className="flex items-center gap-2.5 text-muted">
                  <span aria-hidden className="flex gap-1.5">
                    {[0, 150, 300].map((ms) => (
                      <span key={ms} className="size-2 animate-pulse rounded-full bg-bot-dot motion-reduce:animate-none" style={{ animationDelay: `${ms}ms` }} />
                    ))}
                  </span>
                  {step}
                </p>
              </div>
            ) : null}
            <div ref={end} />
          </div>
        )}

        <div className="space-y-2 px-5 pt-2 pb-4">
          {error ? (
            <p role="alert" className="text-[12.5px] text-red-fg">
              {error}
            </p>
          ) : null}
          <form
            className="flex items-end gap-1.5 rounded-[24px] bg-soft py-1.5 pr-1.5 pl-4 ring-1 ring-transparent transition-shadow focus-within:ring-bot/50"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              ask(text);
            }}
          >
            <textarea
              ref={input}
              data-focus="self"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  ask(text);
                }
              }}
              rows={1}
              maxLength={2000}
              aria-label="Your message"
              placeholder="Start chatting…"
              className="max-h-28 min-h-9 flex-1 resize-none bg-transparent py-2 text-[13.5px] leading-5 [field-sizing:content] placeholder:text-muted"
            />
            <button type="submit" disabled={pending || loading || !text.trim()} className="flex size-9 shrink-0 items-center justify-center rounded-full bg-bot text-on-ink transition-colors disabled:bg-transparent disabled:text-muted">
              <Icon name="send" size={17} />
              <span className="sr-only">Send</span>
            </button>
          </form>
          <p className="px-1 text-center text-[11px] leading-[15px] text-muted">
            {outsideAi ? "Claude, an outside AI service, answers. The Admin can read the chats. Don’t type ID, passport or bank numbers." : "The Admin can read the chats."}
          </p>
        </div>
      </div>

      <button
        ref={face}
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-label="Ask the assistant"
        data-testid="assistant-open"
        className="fixed right-3 bottom-3 z-40 flex size-[60px] items-center justify-center rounded-full bg-card text-ink-2 shadow-[0_6px_22px_rgba(60,50,110,0.28)] ring-1 ring-line transition-transform hover:scale-105 active:scale-95 motion-reduce:transition-none lg:right-7 lg:bottom-7"
      >
        {open ? <Icon name="chevronDown" size={24} /> : <AssistantFace size={46} />}
      </button>
    </div>
  );
}

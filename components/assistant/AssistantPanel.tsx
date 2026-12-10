"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { askAssistantAction, cancelAssistantAction, clearChatAction, confirmAssistantAction, loadChatAction, undoAssistantAction } from "@/app/(app)/assistant/actions";
import { gsap, reducedMotion } from "@/components/motion/gsap";
import { Button, cx } from "@/components/ui/basics";
import type { AssistantReply, ChatTurn } from "@/lib/assistant/types";

const QUICK = [
  { label: "Assign work", send: "Assign work" },
  { label: "What’s overdue", send: "What's overdue" },
  { label: "Find client", send: "Find client" },
  { label: "How do I…", send: "How do I…" },
];
const CHIP = "rounded-full border border-line bg-card px-2.5 py-1 text-left text-[12px] text-ink transition-colors hover:border-azure hover:text-azure-strong disabled:opacity-50";
const LOST = "The server didn’t answer. Please check your connection and try again.";

/** Plain text with line breaks; **bold** from the guide files is shown bold. */
function Text({ children }: { children: string }): ReactNode {
  return (
    <p className="whitespace-pre-line">
      {children.split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : <Fragment key={i}>{part}</Fragment>))}
    </p>
  );
}

/**
 * FinApt's own assistant, beside the pages. It answers from our guide and our tax rules and can
 * prepare a change, but only the Confirm button on a card changes anything. It stays open while
 * you move between pages, and knows which page you are on.
 */
export function AssistantPanel({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const path = usePathname();
  const [turns, setTurns] = useState<ChatTurn[] | null>(null);
  const [outsideAi, setOutsideAi] = useState(false);
  const [asking, setAsking] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const box = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let here = true;
    loadChatAction()
      .then((r) => {
        if (!here) return;
        if ("error" in r) setError(r.error);
        else setOutsideAi(r.outsideAi);
        setTurns("error" in r ? [] : r.turns);
      })
      .catch(() => {
        if (!here) return;
        setError(LOST);
        setTurns([]);
      });
    input.current?.focus();
    return () => {
      here = false;
    };
  }, []);

  useLayoutEffect(() => {
    if (reducedMotion() || !box.current) return;
    gsap.fromTo(box.current, { opacity: 0, x: 24 }, { opacity: 1, x: 0, duration: 0.22, clearProps: "transform,opacity" });
  }, []);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [turns, asking]);

  const ask = useCallback(
    (question: string) => {
      const q = question.trim();
      if (!q || pending) return;
      setError(null);
      setAsking(q);
      setText("");
      start(async () => {
        const r = await askAssistantAction({ text: q, path }).catch(() => ({ error: LOST }));
        if ("error" in r) {
          setError(r.error);
          setText(q); // nothing typed is lost
        } else {
          // a card that wasn't confirmed ends when something else is asked
          setTurns((all) => [...(all ?? []).map((t) => (t.outcome === "proposed" ? { ...t, outcome: "cancelled" as const } : t)), r.turn]);
        }
        setAsking(null);
        input.current?.focus();
      });
    },
    [path, pending],
  );

  const decide = (run: (id: string) => Promise<{ turn: ChatTurn } | { error: string }>, id: string) =>
    start(async () => {
      setError(null);
      const r = await run(id).catch(() => ({ error: LOST }));
      if ("error" in r) setError(r.error);
      else setTurns((all) => (all ?? []).map((t) => (t.id === r.turn.id ? r.turn : t)));
      router.refresh(); // the page behind shows the change
    });

  const clear = () =>
    start(async () => {
      const r = await clearChatAction().catch(() => ({ error: LOST }));
      if ("error" in r) setError(r.error);
      else {
        setTurns([]);
        setError(null);
      }
      input.current?.focus();
    });

  // on a phone the panel covers the page, so it makes way for the page a link opens
  const follow = () => {
    if (window.matchMedia("(max-width: 1023px)").matches) onClose();
  };

  return (
    <div
      ref={box}
      role="dialog"
      aria-label="Assistant"
      data-testid="assistant"
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
      className="fixed inset-x-1.5 top-14 bottom-1.5 z-40 flex flex-col overflow-hidden rounded-[16px] border border-line bg-card text-ink shadow-[0_12px_32px_rgba(22,24,29,0.18)] lg:inset-x-auto lg:top-2.5 lg:right-2.5 lg:bottom-2.5 lg:w-[380px]"
    >
      <div className="flex items-center justify-between gap-2 border-b border-divider px-4 py-3">
        <h2 className="text-[15px] font-semibold">Assistant</h2>
        <div className="flex items-center gap-1">
          {turns?.length ? (
            <Button type="button" variant="ghost" className="h-7 px-2 text-[12.5px] font-normal text-muted" onClick={clear} disabled={pending}>
              Clear chat
            </Button>
          ) : null}
          <button type="button" onClick={onClose} className="flex size-7 items-center justify-center rounded-[8px] text-muted hover:bg-hover hover:text-ink">
            <span aria-hidden>✕</span>
            <span className="sr-only">Close the assistant</span>
          </button>
        </div>
      </div>

      <div role="log" aria-label="Chat" className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 text-[13px]">
        {turns === null ? <p className="text-muted">Loading your chat…</p> : null}
        {turns?.length === 0 && !asking ? (
          <div className="space-y-1.5 text-muted">
            <p>Ask me to find or assign work, create a task, remind a colleague, or explain how something works.</p>
            <p>Nothing changes until you press Confirm.</p>
          </div>
        ) : null}
        {(turns ?? []).map((t, i, all) => (
          <div key={t.id} className="space-y-2" data-testid="assistant-turn">
            <Question text={t.question} />
            <Answer
              turn={t}
              latest={i === all.length - 1 && !asking}
              busy={pending}
              onAsk={ask}
              onFollow={follow}
              onConfirm={() => decide(confirmAssistantAction, t.id)}
              onCancel={() => decide(cancelAssistantAction, t.id)}
              onUndo={() => decide(undoAssistantAction, t.id)}
            />
          </div>
        ))}
        {asking ? (
          <div className="space-y-2">
            <Question text={asking} />
            <p className="text-muted">One moment…</p>
          </div>
        ) : null}
        <div ref={end} />
      </div>

      <div className="space-y-2.5 border-t border-divider px-4 py-3">
        {error ? (
          <p role="alert" className="text-[12.5px] text-red-fg">
            {error}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-1.5">
          {QUICK.map((q) => (
            <button key={q.send} type="button" className={CHIP} disabled={pending} onClick={() => ask(q.send)}>
              {q.label}
            </button>
          ))}
        </div>
        <form
          className="flex items-end gap-2"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            ask(text);
          }}
        >
          <textarea
            ref={input}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                ask(text);
              }
            }}
            rows={1}
            maxLength={1000}
            aria-label="Ask the assistant"
            placeholder="Type here, for example “what’s overdue”"
            className="max-h-28 min-h-9 flex-1 resize-none rounded-[10px] border border-line bg-card px-3 py-2 text-[13px] leading-[18px] [field-sizing:content] placeholder:text-muted focus:border-azure focus:outline-none"
          />
          <Button type="submit" disabled={pending || !text.trim()}>
            Send
          </Button>
        </form>
        {outsideAi ? <p className="text-[11.5px] text-muted">Your question may go to Claude, an outside AI service. Don’t type ID, passport or bank numbers.</p> : null}
      </div>
    </div>
  );
}

function Question({ text }: { text: string }) {
  return (
    <div className="flex justify-end">
      <p className="max-w-[85%] rounded-[12px] rounded-br-[4px] bg-azure-soft px-3 py-2 break-words whitespace-pre-wrap">
        <span className="sr-only">You: </span>
        {text}
      </p>
    </div>
  );
}

const LINK = "font-medium text-azure-strong hover:underline";

function List({ reply, onFollow }: { reply: AssistantReply; onFollow: () => void }) {
  if (!reply.list?.length) return null;
  const Tag = reply.numbered ? "ol" : "ul";
  return (
    <Tag className="divide-y divide-divider rounded-[10px] border border-line">
      {reply.list.map((l, i) => (
        <li key={i} className="flex gap-2 px-3 py-2">
          {reply.numbered ? <span className="w-5 shrink-0 text-right text-muted tabular-nums">{i + 1}.</span> : null}
          <span className="min-w-0 flex-1">
            {l.href ? (
              <Link href={l.href} onClick={onFollow} className={LINK}>
                {l.label}
              </Link>
            ) : (
              <span className="font-medium">{l.label}</span>
            )}
            {l.detail ? <span className="block text-[12px] text-muted">{l.detail}</span> : null}
          </span>
        </li>
      ))}
    </Tag>
  );
}

function Answer({
  turn,
  latest,
  busy,
  onAsk,
  onFollow,
  onConfirm,
  onCancel,
  onUndo,
}: {
  turn: ChatTurn;
  latest: boolean;
  busy: boolean;
  onAsk: (text: string) => void;
  onFollow: () => void;
  onConfirm: () => void;
  onCancel: () => void;
  onUndo: () => void;
}) {
  const r = turn.reply;
  const waiting = turn.outcome === "proposed";
  return (
    <div className="space-y-2.5">
      <span className="sr-only">Assistant: </span>
      <Text>{r.text}</Text>
      <List reply={r} onFollow={onFollow} />

      {r.card ? (
        <section aria-label={r.card.title} data-testid="assistant-card" className={cx("space-y-2 rounded-[12px] border p-3", waiting ? "border-azure" : "border-line")}>
          <h3 className="text-[13.5px] font-semibold">{r.card.title}</h3>
          <ul className="space-y-1 text-[12.5px]">
            {r.card.lines.map((l, i) => (
              <li key={i} className="break-words">
                {l}
              </li>
            ))}
          </ul>
          {r.card.warnings.map((w, i) => (
            <p key={i} className="rounded-[8px] bg-amber-bg px-2.5 py-1.5 text-[12.5px] text-amber-fg">
              {w}
            </p>
          ))}
          {waiting ? (
            <div className="flex gap-2 pt-1">
              <Button type="button" onClick={onConfirm} disabled={busy}>
                {busy ? "Working…" : "Confirm"}
              </Button>
              <Button type="button" variant="secondary" onClick={onCancel} disabled={busy}>
                Cancel
              </Button>
            </div>
          ) : turn.outcome === "cancelled" ? (
            <p className="text-[12.5px] text-muted">Cancelled. Nothing was changed.</p>
          ) : turn.outcome === "confirmed" ? (
            <p className="text-[12.5px] text-muted">Confirmed, but the result wasn’t saved. Please check the task.</p>
          ) : null}
        </section>
      ) : null}

      {turn.after ? (
        <div role="status" className={cx("rounded-[10px] px-3 py-2 text-[12.5px]", turn.outcome === "failed" ? "bg-red-bg text-red-fg" : "bg-green-bg text-green-fg")}>
          <p>{turn.after.text}</p>
          {turn.after.href || turn.after.canUndo ? (
            <p className="mt-1 flex gap-3">
              {turn.after.href ? (
                <Link href={turn.after.href} onClick={onFollow} className="font-medium underline">
                  Open it
                </Link>
              ) : null}
              {turn.after.canUndo ? (
                <button type="button" onClick={onUndo} disabled={busy} className="font-medium underline">
                  Undo
                </button>
              ) : null}
            </p>
          ) : null}
        </div>
      ) : null}

      {/* the suggestions belong to the last answer only: older ones would answer the wrong question */}
      {latest && r.options?.length ? (
        <div className="flex flex-wrap gap-1.5">
          {r.options.map((o, i) => (
            <button key={i} type="button" className={CHIP} disabled={busy} onClick={() => onAsk(o.send)}>
              {o.label}
            </button>
          ))}
        </div>
      ) : null}

      {r.links?.length ? (
        <p className="flex flex-wrap gap-x-3 gap-y-1">
          {r.links.map((l) => (
            <Link key={l.href} href={l.href} onClick={onFollow} className={LINK}>
              {l.label}
            </Link>
          ))}
        </p>
      ) : null}

      {r.sources?.length ? (
        <p className="text-[12px] text-muted" data-testid="assistant-source">
          Source:{" "}
          {r.sources.map((s, i) => (
            <Fragment key={i}>
              {i ? "; " : ""}
              {s.href ? (
                <Link href={s.href} onClick={onFollow} className="underline hover:text-ink">
                  {s.label}
                </Link>
              ) : (
                s.label
              )}
            </Fragment>
          ))}
        </p>
      ) : null}
    </div>
  );
}

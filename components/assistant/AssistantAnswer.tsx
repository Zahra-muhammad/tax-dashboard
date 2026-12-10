"use client";

import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { Button, cx } from "@/components/ui/basics";
import { blocks, type Inline } from "@/lib/assistant/format";
import type { AssistantReply, ChatTurn } from "@/lib/assistant/types";

const CHIP = "rounded-full border border-line bg-card px-2.5 py-1 text-left text-[12px] text-ink transition-colors hover:border-azure hover:text-azure-strong disabled:opacity-50";
const LINK = "font-medium text-azure-strong hover:underline";

function Words({ parts, onFollow }: { parts: Inline[]; onFollow: () => void }): ReactNode {
  return parts.map((p, i) =>
    p.kind === "bold" ? (
      <strong key={i} className="font-semibold">
        {p.text}
      </strong>
    ) : p.kind === "link" ? (
      <Link key={i} href={p.href} onClick={onFollow} className={LINK}>
        {p.text}
      </Link>
    ) : (
      <Fragment key={i}>{p.text}</Fragment>
    ),
  );
}

/** An answer's text: lines, lists, **bold** and links inside the app (lib/assistant/format.ts). */
function Text({ children, onFollow }: { children: string; onFollow: () => void }): ReactNode {
  return (
    <div className="space-y-2 leading-[1.5] break-words">
      {blocks(children).map((b, i) => {
        if (b.kind === "text") {
          return (
            <p key={i}>
              {b.lines.map((l, j) => (
                <Fragment key={j}>
                  {j ? <br /> : null}
                  <Words parts={l} onFollow={onFollow} />
                </Fragment>
              ))}
            </p>
          );
        }
        const items = b.items.map((item, j) => (
          <li key={j} className="pl-0.5 marker:text-muted">
            <Words parts={item} onFollow={onFollow} />
          </li>
        ));
        return b.numbered ? (
          <ol key={i} start={b.start} className="list-decimal space-y-1 pl-5">
            {items}
          </ol>
        ) : (
          <ul key={i} className="list-disc space-y-1 pl-4">
            {items}
          </ul>
        );
      })}
    </div>
  );
}

/** What the person typed. */
export function Question({ text }: { text: string }) {
  return (
    <div className="flex justify-end">
      <p className="max-w-[85%] rounded-[16px] rounded-br-[5px] bg-bot-bubble px-3.5 py-2 break-words whitespace-pre-wrap">
        <span className="sr-only">You: </span>
        {text}
      </p>
    </div>
  );
}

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

/** The assistant's answer: text, tax rules word for word, the Confirm card and what came of it. */
export function Answer({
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
      <Text onFollow={onFollow}>{r.text}</Text>
      <List reply={r} onFollow={onFollow} />

      {r.quotes?.map((q, i) => (
        <figure key={i} data-testid="assistant-rule" className="rounded-[10px] border-l-[3px] border-azure bg-soft px-3 py-2 text-[12.5px]">
          <figcaption className="mb-1 text-muted">
            {q.href ? (
              <Link href={q.href} onClick={onFollow} className="underline hover:text-ink">
                {q.label}
              </Link>
            ) : (
              q.label
            )}
          </figcaption>
          <p className="break-words whitespace-pre-line">{q.text}</p>
        </figure>
      ))}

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

      {r.note ? <p className="rounded-[8px] bg-amber-bg px-2.5 py-1.5 text-[12px] text-amber-fg">{r.note}</p> : null}
    </div>
  );
}

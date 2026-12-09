import Link from "next/link";
import type { ReactNode } from "react";
import { cx, Pill } from "@/components/ui/basics";
import { Icon, type IconName } from "@/components/ui/icons";
import { STATUS_LABELS, STATUS_TONE, type ClientStatus } from "@/lib/clients/schema";

/**
 * ONE client profile (user, 9 Dec 2026): the client page and each piece of work (a task,
 * its calculator) share this header and these tabs, so opening a client from a service
 * page lands inside the same profile, not on a separate one.
 */
export const CLIENT_TABS = [
  ["overview", "Overview", "dashboard"],
  ["services", "Services", "layers"],
  ["calculations", "Calculations", "calculator"],
  ["documents", "Documents", "file"],
  ["communication", "Communication", "chat"],
  ["fees", "Fees & payments", "coins"],
  ["history", "History", "history"],
] as const satisfies readonly (readonly [string, string, IconName])[];

export type ClientTab = (typeof CLIENT_TABS)[number][0];

export function isClientTab(value: unknown): value is ClientTab {
  return CLIENT_TABS.some(([k]) => k === value);
}

/** "Al Noor Trading LLC" → "AN" */
export function clientInitials(name: string): string {
  const parts = name
    .replace(/[^A-Za-z0-9 ]/g, " ")
    .trim()
    .split(/\s+/)
    .filter((w) => !/^(LLC|FZE|FZCO|FZ|L\.?L\.?C)$/i.test(w));
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
}

export interface ClientHead {
  id: string;
  legal_name: string;
  trade_name: string | null;
  status: string;
  ct_trn: string | null;
  vat_trn: string | null;
  owner: { full_name: string } | null;
}

/** Clients / <client> / … */
export function ClientCrumbs({ client, trail }: { client: Pick<ClientHead, "id" | "legal_name">; trail?: { label: string; href?: string }[] }) {
  return (
    <nav aria-label="Breadcrumb" className="mb-3 flex min-w-0 items-center gap-1.5 text-[13px] text-muted">
      <Icon name="clients" size={15} className="shrink-0" />
      <Link href="/clients" className="shrink-0 hover:text-ink hover:underline">
        Clients
      </Link>
      <span aria-hidden>/</span>
      {trail?.length ? (
        <Link href={`/clients/${client.id}`} className="truncate hover:text-ink hover:underline">
          {client.legal_name}
        </Link>
      ) : (
        <span className="truncate text-ink-2">{client.legal_name}</span>
      )}
      {trail?.map((t, i) => (
        <span key={`${t.label}-${i}`} className="flex min-w-0 items-center gap-1.5">
          <span aria-hidden>/</span>
          {t.href ? (
            <Link href={t.href} className="truncate hover:text-ink hover:underline">
              {t.label}
            </Link>
          ) : (
            <span className="truncate text-ink-2">{t.label}</span>
          )}
        </span>
      ))}
    </nav>
  );
}

/**
 * The client's name, status, owner and TRNs. On the client page the name is the page's
 * heading; on a task page the task is the heading, so the client's name is a link back.
 */
export function ClientIdentity({ client, actions, compact }: { client: ClientHead; actions?: ReactNode; compact?: boolean }) {
  const status = client.status as ClientStatus;
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div className="flex min-w-0 items-start gap-3.5">
        <span
          aria-hidden
          className={cx(
            "flex shrink-0 items-center justify-center rounded-full bg-azure-soft font-semibold text-azure-strong ring-4 ring-soft",
            compact ? "size-10 text-[13px]" : "size-12 text-[15px]",
          )}
        >
          {clientInitials(client.legal_name)}
        </span>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            {compact ? (
              <Link href={`/clients/${client.id}`} className="text-[19px] leading-tight font-semibold tracking-tight hover:underline">
                {client.legal_name}
              </Link>
            ) : (
              <h1 className="text-[24px] leading-tight font-semibold tracking-tight">{client.legal_name}</h1>
            )}
            <Pill tone={STATUS_TONE[status]}>{STATUS_LABELS[status] ?? client.status}</Pill>
          </div>
          <p className="mt-1 text-[13px] text-muted" data-testid="client-summary">
            Owner {client.owner?.full_name ?? "not set"} · CT TRN <span className="text-ink-2 tabular-nums">{client.ct_trn ?? "none"}</span> · VAT TRN{" "}
            <span className="text-ink-2 tabular-nums">{client.vat_trn ?? "none"}</span>
            {client.trade_name ? <> · trading as {client.trade_name}</> : null}
          </p>
        </div>
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}

/** The profile's sections. A task page sits under "Services". */
export function ClientTabs({ clientId, current, counts }: { clientId: string; current: ClientTab; counts?: Partial<Record<ClientTab, number>> }) {
  return (
    <nav aria-label="Client sections" className="mt-5 mb-5 flex gap-1 overflow-x-auto border-b border-line [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {CLIENT_TABS.map(([key, label, icon]) => {
        const n = counts?.[key];
        return (
          <Link
            key={key}
            href={`/clients/${clientId}?tab=${key}`}
            aria-current={current === key ? "page" : undefined}
            className={cx(
              "-mb-px flex items-center gap-1.5 border-b-2 px-3 py-2 text-[13.5px] whitespace-nowrap",
              current === key ? "border-ink font-medium text-ink" : "border-transparent text-muted hover:text-ink",
            )}
          >
            <Icon name={icon} size={15} />
            {label}
            {n ? <span className="rounded-full bg-soft px-1.5 text-[11px] leading-[17px] font-medium text-ink-2 tabular-nums ring-1 ring-line">{n}</span> : null}
          </Link>
        );
      })}
    </nav>
  );
}

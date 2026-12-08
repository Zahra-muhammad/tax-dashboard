"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { signOut } from "@/app/login/actions";
import { cx } from "@/components/ui/basics";
import { Icon, type IconName } from "@/components/ui/icons";
import type { NavItem, NavLink, TaxCode } from "@/lib/auth/permissions";

interface Props {
  nav: NavItem[];
  userName: string;
  roleLabel: string;
  demo: boolean;
  /** Preview mode: this bar replaces the demo banner, and "Log out" becomes a link to /setup. */
  preview?: ReactNode;
  children: ReactNode;
}

const ICON: Record<string, IconName> = {
  "/dashboard": "dashboard",
  "/my-work": "work",
  "/calendar": "calendar",
  "/clients": "clients",
  "/calculator": "calculator",
  "/proposals": "proposals",
  "/payments": "payments",
  "/team": "team",
  "/settings": "settings",
  "/outbox": "outbox",
};

const TAX_SQUARE: Record<TaxCode, string> = {
  ct: "bg-tax-ct",
  vat: "bg-tax-vat",
  tp: "bg-tax-tp",
  einvoicing: "bg-tax-einv",
  "pillar-two": "bg-tax-p2",
};

/** "Hamza Qureshi" → "HQ" */
function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts.at(-1)?.[0] ?? "") : "")).toUpperCase() || "?";
}

const ITEM = "flex h-9 items-center gap-2.5 rounded-[10px] px-2.5 text-[14px] transition-colors";
const ACTIVE = "bg-card font-semibold text-ink shadow-[0_1px_2px_rgba(22,24,29,0.06)] ring-1 ring-line";
const IDLE = "text-ink-2 hover:bg-card/70 hover:text-ink";

/**
 * The app shell (approved design): a light grey sidebar with icons and small
 * section labels, a white active item with a teal icon, and the app as one white
 * panel on the light grey page. On phones the sidebar becomes a menu button.
 * Menu order is the brief's: Dashboard, My Work, Calendar, Clients, Services
 * (Corporate Tax, VAT, Transfer Pricing, E-invoicing, Pillar Two "On hold"),
 * then Proposals, Payments, Team, Settings, Outbox.
 */
export function AppShell({ nav, userName, roleLabel, demo, preview, children }: Props) {
  // the top bar (demo or preview) is 30px tall; the laptop sidebar sits below it
  const banner = demo || Boolean(preview);
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [servicesOpen, setServicesOpen] = useState(true);
  const close = () => setMenuOpen(false);

  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  const groupIndex = nav.findIndex((i) => i.kind === "group");

  const link = (item: NavLink) => {
    const active = isActive(item.href);
    return (
      <li key={item.href}>
        <Link href={item.href} onClick={close} aria-current={active ? "page" : undefined} className={cx(ITEM, active ? ACTIVE : IDLE)}>
          <Icon name={ICON[item.href] ?? "dashboard"} className={active ? "text-teal" : "text-muted"} />
          <span className="flex-1">{item.label}</span>
          {item.count !== undefined && item.count > 0 ? (
            <span className="min-w-[22px] rounded-full bg-line px-1.5 text-center text-[11.5px] leading-[18px] font-medium text-ink-2">
              {item.count}
              {/* read out as "12 open tasks"; a plain number with hidden words, not an aria-label */}
              {item.countLabel ? <span className="sr-only"> {item.countLabel.replace(/^\d+\s*/, "")}</span> : null}
            </span>
          ) : null}
        </Link>
      </li>
    );
  };

  const heading = (label: string) => (
    <li key={`h-${label}`} className="px-2.5 pt-5 pb-1.5 text-[12px] text-muted">
      {label}
    </li>
  );

  const sidebar = (
    <nav aria-label="Main" className="flex h-full flex-col">
      <Link href="/dashboard" onClick={close} className="flex items-center gap-2.5 px-5 pt-5 pb-2">
        <span aria-hidden className="flex size-[30px] shrink-0 items-center justify-center rounded-[9px] bg-teal text-[14px] font-bold text-white">
          F
        </span>
        <span className="min-w-0">
          <span className="block text-[15.5px] leading-tight font-semibold">FinApt Tax</span>
          <span className="block text-[12px] leading-tight text-muted">Staff workspace</span>
        </span>
      </Link>

      <ul className="flex-1 space-y-0.5 overflow-y-auto px-3 pb-4">
        {heading("Main menu")}
        {nav.map((item, i) => {
          if (item.kind === "link") {
            // everything after the Services group sits under "Business"
            return i === groupIndex + 1 && groupIndex >= 0 ? [heading("Business"), link(item)] : link(item);
          }
          return (
            <li key={item.label}>
              <button
                type="button"
                onClick={() => setServicesOpen((v) => !v)}
                aria-expanded={servicesOpen}
                title={servicesOpen ? "Hide services" : "Show services"}
                className="group flex w-full items-center justify-between px-2.5 pt-5 pb-1.5 text-[12px] text-muted hover:text-ink-2"
              >
                {item.label}
                <span aria-hidden className={cx("text-[10px] opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100", servicesOpen ? "" : "-rotate-90")}>
                  ▾
                </span>
              </button>
              {servicesOpen ? (
                <ul className="space-y-0.5">
                  {item.items.map((s) => {
                    const active = isActive(s.href);
                    return (
                      <li key={s.href}>
                        <Link
                          href={s.href}
                          onClick={close}
                          aria-current={active ? "page" : undefined}
                          className={cx(ITEM, active ? ACTIVE : IDLE, s.onHold && !active && "text-faint")}
                        >
                          <span aria-hidden className="flex size-[18px] items-center justify-center">
                            <span className={cx("size-3 rounded-[4px]", TAX_SQUARE[s.tax], s.onHold && "opacity-70")} />
                          </span>
                          <span className="flex-1">{s.label}</span>
                          {s.onHold ? (
                            <span className="rounded-full bg-line px-1.5 text-[11px] leading-[18px] font-medium text-muted">On hold</span>
                          ) : s.count !== undefined ? (
                            <span className="text-[13px] text-muted tabular-nums">
                              {s.count}
                              <span className="sr-only"> open tasks</span>
                            </span>
                          ) : null}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </li>
          );
        })}
      </ul>

      <div className="mx-3 flex items-center gap-2.5 border-t border-line px-1.5 py-3.5">
        <Link href="/account" onClick={close} className="flex min-w-0 flex-1 items-center gap-2.5 rounded-[10px]">
          <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-full bg-teal-soft text-[12px] font-semibold text-teal-strong">
            {initials(userName)}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[13.5px] leading-tight font-semibold">{userName}</span>
            <span className="block truncate text-[12px] leading-tight text-muted">{roleLabel}</span>
          </span>
        </Link>
        {preview ? (
          <Link href="/setup" onClick={close} className="shrink-0 text-[12px] text-muted hover:text-ink hover:underline">
            Connect
          </Link>
        ) : (
          <form action={signOut} className="shrink-0">
            <button type="submit" className="flex items-center gap-1 rounded-[8px] px-1.5 py-1 text-[12px] text-muted hover:bg-card hover:text-ink">
              <Icon name="logout" size={15} />
              Log out
            </button>
          </form>
        )}
      </div>
    </nav>
  );

  return (
    <div className="min-h-screen">
      {preview ??
        (demo ? (
          <div className="sticky top-0 z-40 bg-amber-bg px-4 py-1.5 text-center text-[12px] font-medium text-amber-fg" data-testid="demo-banner">
            DEMO DATA: every client, task and invoice here is fake. Remove it with <code>npm run seed:reset</code>.
          </div>
        ) : null)}

      <div className="lg:p-2.5">
        <div className={cx("flex bg-card lg:rounded-card lg:border lg:border-line", banner ? "min-h-[calc(100vh-30px)] lg:min-h-[calc(100vh-50px)]" : "min-h-screen lg:min-h-[calc(100vh-20px)]")}>
          {/* laptop: the sidebar, inside the white panel */}
          <aside className="hidden w-[236px] shrink-0 border-r border-line bg-soft lg:block lg:rounded-l-card">
            <div className={cx("sticky", banner ? "top-[40px] h-[calc(100vh-50px)]" : "top-2.5 h-[calc(100vh-20px)]")}>{sidebar}</div>
          </aside>

          <div className="min-w-0 flex-1">
            {/* phone: top bar + menu button */}
            <header className={cx("sticky z-20 flex h-14 items-center justify-between border-b border-line bg-card px-4 lg:hidden", banner ? "top-[30px]" : "top-0")}>
              <Link href="/dashboard" className="flex items-center gap-2.5">
                <span aria-hidden className="flex size-7 items-center justify-center rounded-[8px] bg-teal text-[13px] font-bold text-white">
                  F
                </span>
                <span className="text-[15px] font-semibold">FinApt Tax</span>
              </Link>
              <button
                type="button"
                onClick={() => setMenuOpen(true)}
                aria-label="Open menu"
                aria-expanded={menuOpen}
                className="flex size-9 items-center justify-center rounded-[10px] border border-line bg-card text-ink"
              >
                <Icon name="menu" />
              </button>
            </header>

            <main className="px-4 py-6 sm:px-7 lg:pt-6 lg:pb-10">
              <div className="mx-auto max-w-[1320px]">{children}</div>
            </main>
          </div>
        </div>
      </div>

      {menuOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <button type="button" aria-label="Close menu" className="absolute inset-0 bg-ink/30" onClick={close} />
          <div className="absolute inset-y-0 left-0 w-[260px] max-w-[85vw] bg-soft">{sidebar}</div>
        </div>
      ) : null}
    </div>
  );
}

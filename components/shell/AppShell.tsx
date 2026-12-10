"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { signOut } from "@/app/login/actions";
import { AssistantPanel } from "@/components/assistant/AssistantPanel";
import { gsap, reducedMotion } from "@/components/motion/gsap";
import { NavProgress } from "@/components/motion/NavProgress";
import { BellButton, NotificationPanel } from "@/components/notifications/NotificationBell";
import { useNotifications } from "@/components/notifications/useNotifications";
import { cx } from "@/components/ui/basics";
import { Icon, type IconName } from "@/components/ui/icons";
import type { NavGroup, NavItem, NavLink, Role, TaxCode } from "@/lib/auth/permissions";
import { searchPages } from "@/lib/search/pages";
import { SearchPalette } from "./SearchPalette";

interface Props {
  nav: NavItem[];
  /** decides which pages the search lists (the search API checks the role itself) */
  role: Role;
  userName: string;
  roleLabel: string;
  /** how many notifications are unread (the bell); left out in the preview, which has no bell */
  unread?: number;
  /** FinApt's own assistant (Settings → General switches it off) */
  assistant?: boolean;
  /** Preview mode: a strip at the top, and "Log out" becomes a link to /setup. */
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

const ITEM = "flex h-8 items-center gap-2.5 rounded-[9px] px-2.5 text-[13px] transition-colors";
/** the page you're on: a filled Dark Azure pill */
const ACTIVE = "bg-azure font-semibold text-white";
const IDLE = "text-frame-text hover:bg-frame-2 hover:text-frame-ink";

/**
 * The app shell (user's reference picture, 9 Dec 2026): the app sits in a dark frame.
 * The menu is on the dark frame at the left: the FinApt logo, "Search anything" ("/"
 * or Ctrl+K opens it), the menu items (the page you're on is a filled azure pill; Services
 * folds open with its five taxes) and the person in a small card at the bottom.
 * The pages sit in one light rounded panel to the right. On phones the menu is a
 * button at the top that opens the same menu.
 * The bell (notifications) sits next to the logo; on phones, in the top bar. "Ask the
 * assistant" opens its panel at the right, which stays open from page to page.
 * Menu order is the brief's: Dashboard, My Work, Calendar, Clients, Calculator,
 * Services (Corporate Tax, VAT, Transfer Pricing, E-invoicing, Pillar Two "On hold"),
 * then Proposals, Payments, Team, Settings, Outbox.
 */
export function AppShell({ nav, role, userName, roleLabel, unread, assistant = false, preview, children }: Props) {
  // the preview strip is 30px tall; the menu and the panel sit below it
  const banner = Boolean(preview);
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  // Services is open on a service page, folded elsewhere, until someone clicks it
  const [servicesChoice, setServicesChoice] = useState<boolean | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const close = () => setMenuOpen(false);
  const hasBell = unread !== undefined && !preview;
  const notifications = useNotifications(unread ?? 0, hasBell);
  const [bellOpen, setBellOpen] = useState(false);
  const closeBell = useCallback(() => setBellOpen(false), []);
  const hasAssistant = assistant && !preview;
  // stays open from page to page (the shell isn't rebuilt when you move)
  const [chatOpen, setChatOpen] = useState(false);
  // phones: the menu slides in from the left
  const sheetRef = useRef<HTMLDivElement>(null);
  const shadeRef = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (!menuOpen || reducedMotion() || !sheetRef.current || !shadeRef.current) return;
    gsap.fromTo(shadeRef.current, { opacity: 0 }, { opacity: 1, duration: 0.2 });
    gsap.fromTo(sheetRef.current, { xPercent: -100 }, { xPercent: 0, duration: 0.3, clearProps: "transform" });
  }, [menuOpen]);
  const pages = useMemo(() => searchPages(nav, role), [nav, role]);

  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  const groupIndex = nav.findIndex((i) => i.kind === "group");
  const group = nav.find((i): i is NavGroup => i.kind === "group");
  const onService = group?.items.some((s) => isActive(s.href)) ?? false;
  const servicesOpen = servicesChoice ?? onService;

  // Ctrl+K (⌘K on a Mac) opens the search anywhere; "/" too, unless you're typing somewhere
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen(true);
        return;
      }
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))) return;
      e.preventDefault();
      setSearchOpen(true);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const link = (item: NavLink) => {
    const active = isActive(item.href);
    return (
      <li key={item.href}>
        <Link href={item.href} onClick={close} aria-current={active ? "page" : undefined} className={cx(ITEM, active ? ACTIVE : IDLE)}>
          <Icon name={ICON[item.href] ?? "dashboard"} size={16} />
          <span className="flex-1">{item.label}</span>
          {item.count !== undefined && item.count > 0 ? (
            <span
              className={cx(
                "min-w-[20px] rounded-full px-1.5 text-center text-[11px] leading-[17px] font-medium tabular-nums",
                active ? "bg-white/20 text-white" : "bg-frame-2 text-frame-text ring-1 ring-frame-line",
              )}
            >
              {item.count}
              {/* read out as "12 open tasks"; a plain number with hidden words, not an aria-label */}
              {item.countLabel ? <span className="sr-only"> {item.countLabel.replace(/^\d+\s*/, "")}</span> : null}
            </span>
          ) : null}
        </Link>
      </li>
    );
  };

  const services = (g: NavGroup) => (
    <li key={g.label}>
      <button
        type="button"
        onClick={() => setServicesChoice(!servicesOpen)}
        aria-expanded={servicesOpen}
        className={cx(ITEM, "w-full", onService && !servicesOpen ? "font-semibold text-frame-ink" : IDLE)}
      >
        <Icon name="layers" size={16} />
        <span className="flex-1 text-left">{g.label}</span>
        <Icon name="chevronDown" size={13} className={cx("transition-transform", !servicesOpen && "-rotate-90")} />
      </button>
      {servicesOpen ? (
        <ul className="mt-0.5 space-y-0.5">
          {g.items.map((s) => {
            const active = isActive(s.href);
            return (
              <li key={s.href}>
                <Link
                  href={s.href}
                  onClick={close}
                  aria-current={active ? "page" : undefined}
                  className={cx(ITEM, "pl-[38px]", active ? ACTIVE : IDLE, s.onHold && !active && "opacity-60")}
                >
                  <span aria-hidden className={cx("size-2 shrink-0 rounded-[3px]", TAX_SQUARE[s.tax])} />
                  <span className="flex-1">{s.label}</span>
                  {s.onHold ? (
                    <span className="text-[11px]">On hold</span>
                  ) : s.count !== undefined ? (
                    <span className={cx("text-[12px] tabular-nums", active ? "text-white/80" : "")}>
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

  // rendered twice: the laptop menu and the phone menu
  const sidebar = (where: "desk" | "phone") => (
    <nav aria-label="Main" className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-2 pt-5 pr-3 pb-1 pl-5">
        <Link href="/dashboard" onClick={close} className="flex min-w-0 items-center gap-2.5">
          <span aria-hidden className="flex size-7 shrink-0 items-center justify-center rounded-[8px] bg-azure text-[13px] font-bold text-white">
            F
          </span>
          <span className="text-[15px] font-semibold tracking-tight text-frame-ink">FinApt Tax</span>
        </Link>
        {/* phones have it in the top bar */}
        {hasBell && where === "desk" ? (
          <BellButton unread={notifications.unread} open={bellOpen} onClick={() => setBellOpen((o) => !o)} className="size-8 rounded-[9px] bg-frame-2 ring-1 ring-frame-line" />
        ) : null}
      </div>

      {/* search anything: clients, TRNs, tasks, invoices, dates, pages… */}
      <button
        type="button"
        onClick={() => {
          close();
          setSearchOpen(true);
        }}
        aria-haspopup="dialog"
        className="mx-3 mt-4 flex h-8 items-center gap-2 rounded-[9px] border border-frame-line bg-frame-2 px-2.5 text-left text-[12.5px] text-frame-text transition-colors hover:border-azure-light/40 hover:text-frame-ink"
      >
        <Icon name="search" size={14} />
        <span className="flex-1">Search anything</span>
        {where === "desk" ? (
          <kbd aria-hidden className="rounded-[5px] border border-frame-line px-1.5 font-sans text-[10.5px] leading-[16px]">
            /
          </kbd>
        ) : null}
      </button>

      {/* phones have it in the top bar */}
      {hasAssistant && where === "desk" ? (
        <button
          type="button"
          onClick={() => setChatOpen((o) => !o)}
          aria-expanded={chatOpen}
          data-testid="assistant-open"
          className="mx-3 mt-2 flex h-8 items-center gap-2 rounded-[9px] border border-frame-line bg-frame-2 px-2.5 text-left text-[12.5px] text-frame-text transition-colors hover:border-azure-light/40 hover:text-frame-ink"
        >
          <Icon name="chat" size={14} />
          <span className="flex-1">Ask the assistant</span>
        </button>
      ) : null}

      <div aria-hidden className="mx-4 mt-4 border-t border-frame-line" />

      <ul className="flex-1 space-y-0.5 overflow-y-auto px-3 py-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {nav.map((item, i) => {
          if (item.kind === "group") return services(item);
          // a thin line before the business pages (Proposals onwards)
          return i === groupIndex + 1 && groupIndex >= 0
            ? [
                <li key="line" aria-hidden className="mx-1 my-2.5 border-t border-frame-line" />,
                link(item),
              ]
            : link(item);
        })}
      </ul>

      {/* the person */}
      <div className="m-3 mt-0 flex items-center gap-1.5 rounded-[12px] bg-frame-2 p-1.5 ring-1 ring-frame-line">
        <Link href="/account" onClick={close} className="flex min-w-0 flex-1 items-center gap-2.5 rounded-[8px] p-0.5">
          <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-full bg-azure-light text-[11.5px] font-semibold text-ink">
            {initials(userName)}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[13px] leading-tight font-semibold text-frame-ink">{userName}</span>
            <span className="block truncate text-[11.5px] leading-tight text-frame-text">{roleLabel}</span>
          </span>
        </Link>
        {preview ? (
          <Link href="/setup" onClick={close} className="shrink-0 px-1.5 text-[12px] text-frame-text hover:text-frame-ink hover:underline">
            Connect
          </Link>
        ) : (
          <form action={signOut} className="shrink-0">
            <button type="submit" title="Log out" className="flex size-8 items-center justify-center rounded-[8px] text-frame-text hover:bg-frame hover:text-frame-ink">
              <Icon name="logout" size={16} />
              <span className="sr-only">Log out</span>
            </button>
          </form>
        )}
      </div>
    </nav>
  );

  return (
    <div data-shell className="min-h-screen bg-frame">
      <Suspense fallback={null}>
        <NavProgress />
      </Suspense>
      {preview}

      <div className="lg:flex">
        {/* laptop: the menu, on the dark frame */}
        <aside className="hidden w-[228px] shrink-0 lg:block">
          <div className={cx("sticky", banner ? "top-[30px] h-[calc(100vh-30px)]" : "top-0 h-screen")}>{sidebar("desk")}</div>
        </aside>

        <div className="min-w-0 flex-1 lg:py-2.5 lg:pr-2.5">
          {/* phone: top bar + menu button, on the dark frame */}
          <header className={cx("sticky z-20 flex h-14 items-center justify-between bg-frame px-4 lg:hidden", banner ? "top-[30px]" : "top-0")}>
            <Link href="/dashboard" className="flex items-center gap-2.5">
              <span aria-hidden className="flex size-7 items-center justify-center rounded-[8px] bg-azure text-[13px] font-bold text-white">
                F
              </span>
              <span className="text-[15px] font-semibold text-frame-ink">FinApt Tax</span>
            </Link>
            <div className="flex items-center gap-2.5">
              {hasAssistant ? (
                <button
                  type="button"
                  onClick={() => setChatOpen((o) => !o)}
                  aria-expanded={chatOpen}
                  aria-label="Ask the assistant"
                  className="flex size-9 items-center justify-center rounded-[10px] bg-frame-2 text-frame-text ring-1 ring-frame-line"
                >
                  <Icon name="chat" size={17} />
                </button>
              ) : null}
              {hasBell ? (
                <BellButton unread={notifications.unread} open={bellOpen} onClick={() => setBellOpen((o) => !o)} className="size-9 rounded-[10px] bg-frame-2 ring-1 ring-frame-line" />
              ) : null}
              <button
                type="button"
                onClick={() => setMenuOpen(true)}
                aria-label="Open menu"
                aria-expanded={menuOpen}
                className="flex size-9 items-center justify-center rounded-[10px] bg-frame-2 text-frame-ink ring-1 ring-frame-line"
              >
                <Icon name="menu" />
              </button>
            </div>
          </header>

          {/* the pages: one light rounded panel. On laptops it fills the screen and stays
              put; only what's inside it scrolls (no visible scroll bar, the user's choice).
              A page part marked data-fill (the calendar) takes the panel's leftover height. */}
          <main
            data-panel
            className={cx(
              "mx-1.5 mb-1.5 rounded-[16px] bg-card lg:mx-0 lg:mb-0 lg:overflow-y-auto lg:overscroll-contain lg:[scrollbar-width:none] lg:[&::-webkit-scrollbar]:hidden",
              banner ? "min-h-[calc(100vh-92px)] lg:h-[calc(100vh-50px)] lg:min-h-0" : "min-h-[calc(100vh-62px)] lg:h-[calc(100vh-20px)] lg:min-h-0",
            )}
          >
            {/* laptops: everything inside the panel 10% smaller (user, 9 Dec 2026) */}
            <div className="flex min-h-full flex-col px-4 py-5 sm:px-7 lg:pt-6 lg:pb-8 lg:[zoom:0.9]">
              <div className="mx-auto w-full max-w-[1320px] flex-1 lg:max-w-[1460px] xl:has-[[data-fill]]:flex xl:has-[[data-fill]]:flex-col">{children}</div>
            </div>
          </main>
        </div>
      </div>

      {chatOpen && hasAssistant ? <AssistantPanel onClose={() => setChatOpen(false)} /> : null}

      {bellOpen && hasBell ? <NotificationPanel data={notifications} role={role} onClose={closeBell} /> : null}

      {searchOpen ? <SearchPalette onClose={() => setSearchOpen(false)} pages={pages} pagesOnly={Boolean(preview)} /> : null}

      {menuOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <button ref={shadeRef} type="button" aria-label="Close menu" className="absolute inset-0 bg-black/50" onClick={close} />
          <div ref={sheetRef} className="absolute inset-y-0 left-0 w-[260px] max-w-[85vw] bg-frame">{sidebar("phone")}</div>
        </div>
      ) : null}
    </div>
  );
}

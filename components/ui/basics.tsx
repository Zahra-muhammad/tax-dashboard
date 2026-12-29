import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

export function cx(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(" ");
}

export function Card({ className, children, ...rest }: ComponentProps<"section">) {
  return (
    <section className={cx("rounded-card border border-line bg-card", className)} {...rest}>
      {children}
    </section>
  );
}

export function CardHeader({ title, action, subtitle }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-3.5">
      <div>
        <h2 className="text-[15px] font-semibold">{title}</h2>
        {subtitle ? <p className="mt-0.5 text-[12.5px] text-muted">{subtitle}</p> : null}
      </div>
      {action}
    </div>
  );
}

export type PillTone = "red" | "amber" | "grey" | "green" | "blue" | "yellow";

const PILL: Record<PillTone, string> = {
  red: "bg-red-bg text-red-fg",
  amber: "bg-amber-bg text-amber-fg",
  grey: "bg-grey-bg text-grey-fg",
  green: "bg-green-bg text-green-fg",
  blue: "bg-blue-bg text-blue-fg",
  yellow: "bg-yellow-bg text-yellow-fg",
};

/** Small soft status tag: red = overdue/urgent, amber = due soon, grey = neutral, green = done, blue = watch (documents, licences). */
export function Pill({ tone = "grey", children, title }: { tone?: PillTone; children: ReactNode; title?: string }) {
  return (
    <span title={title} className={cx("inline-flex items-center rounded-full px-2 py-0.5 text-[12px] leading-[17px] font-semibold whitespace-nowrap", PILL[tone])}>
      {children}
    </span>
  );
}

/** Shown next to any figure or deadline that comes from a tax rule the Head hasn't confirmed yet. */
export function UnconfirmedTag() {
  return (
    <Pill tone="yellow" title="This figure comes from a tax rule the Head of department hasn't confirmed yet.">
      Not yet confirmed by the tax team
    </Pill>
  );
}

export type TaxKey = "CT" | "VAT" | "TP" | "EINV" | "P2";

const TAX_COLOUR: Record<TaxKey, string> = {
  CT: "bg-tax-ct",
  VAT: "bg-tax-vat",
  TP: "bg-tax-tp",
  EINV: "bg-tax-einv",
  P2: "bg-tax-p2",
};

export function TaxDot({ tax, className }: { tax: TaxKey; className?: string }) {
  return <span aria-hidden className={cx("inline-block size-2 shrink-0 rounded-full", TAX_COLOUR[tax], className)} />;
}

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-[21px] font-semibold tracking-tight">{title}</h1>
        {description ? <p className="mt-1 max-w-2xl text-[13px] text-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}

export function EmptyState({ title, children, icon = "○" }: { title: string; children?: ReactNode; icon?: string }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      <div aria-hidden className="mb-3 text-2xl text-faint">
        {icon}
      </div>
      <p className="font-medium">{title}</p>
      {children ? <div className="mt-1 max-w-md text-[13px] text-muted">{children}</div> : null}
    </div>
  );
}

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

const BUTTON: Record<ButtonVariant, string> = {
  primary: "bg-azure text-white hover:bg-azure-hover disabled:bg-faint",
  secondary: "border border-line-strong bg-card text-ink hover:bg-hover disabled:text-faint",
  ghost: "text-ink hover:bg-hover disabled:text-faint",
  danger: "border border-line-strong bg-card text-red-fg hover:bg-red-bg disabled:text-faint",
};

const BUTTON_BASE =
  "inline-flex h-[34px] items-center justify-center gap-2 rounded-[9px] px-3 text-[12.5px] font-medium transition-[color,background-color,border-color,transform] duration-150 active:scale-[0.97] disabled:cursor-not-allowed disabled:active:scale-100 motion-reduce:active:scale-100";

/** The button look for a plain <a> (a file download, which a Next Link would try to prefetch). */
export const buttonClass = (variant: ButtonVariant = "secondary") => cx(BUTTON_BASE, BUTTON[variant]);

export function Button({ variant = "primary", className, ...rest }: ComponentProps<"button"> & { variant?: ButtonVariant }) {
  return <button className={cx(BUTTON_BASE, BUTTON[variant], className)} {...rest} />;
}

export function ButtonLink({
  variant = "secondary",
  className,
  ...rest
}: ComponentProps<typeof Link> & { variant?: ButtonVariant }) {
  return <Link className={cx(BUTTON_BASE, BUTTON[variant], className)} {...rest} />;
}

export function NoAccess({ area, who }: { area: string; who: string }) {
  return (
    <Card className="mx-auto mt-10 max-w-lg" data-testid="no-access">
      <EmptyState title="You don't have access to this page" icon="🔒">
        {area} is only available to {who}. If you need it, ask the Admin to check your role.
      </EmptyState>
    </Card>
  );
}

/** Placeholder for pages built in later phases. */
export function ComingInPhase({ phase, what }: { phase: number; what: string }) {
  return (
    <Card>
      <EmptyState title={`Coming in Phase ${phase}`} icon="◌">
        {what}
      </EmptyState>
    </Card>
  );
}

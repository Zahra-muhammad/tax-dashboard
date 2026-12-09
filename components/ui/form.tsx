import type { ComponentProps, ReactNode } from "react";
import { cx } from "./basics";

const CONTROL =
  "h-9 w-full rounded-[9px] border border-line-strong bg-card px-3 text-[13.5px] text-ink placeholder:text-faint focus:border-ink focus:outline-none disabled:bg-canvas";

export function Field({
  label,
  htmlFor,
  hint,
  error,
  children,
}: {
  label: string;
  htmlFor: string;
  hint?: ReactNode;
  error?: string | string[] | undefined;
  children: ReactNode;
}) {
  const errors = Array.isArray(error) ? error : error ? [error] : [];
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-[12.5px] font-medium">
        {label}
      </label>
      {children}
      {hint && errors.length === 0 ? <p className="text-[12px] text-muted">{hint}</p> : null}
      {errors.map((e) => (
        <p key={e} className="text-[12px] text-red-fg" role="alert">
          {e}
        </p>
      ))}
    </div>
  );
}

export function Input({ className, ...rest }: ComponentProps<"input">) {
  return <input className={cx(CONTROL, className)} {...rest} />;
}

export function Select({ className, ...rest }: ComponentProps<"select">) {
  return <select className={cx(CONTROL, "pr-8", className)} {...rest} />;
}

export function FormMessage({ tone, children }: { tone: "error" | "success" | "info"; children: ReactNode }) {
  const styles = {
    error: "border-red-bg bg-red-bg text-red-fg",
    success: "border-green-bg bg-green-bg text-green-fg",
    info: "border-line bg-canvas text-muted",
  }[tone];
  return (
    <div role={tone === "error" ? "alert" : "status"} className={cx("rounded-[10px] border px-3 py-2 text-[13px]", styles)}>
      {children}
    </div>
  );
}

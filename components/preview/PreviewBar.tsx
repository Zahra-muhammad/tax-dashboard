import Link from "next/link";
import { viewPreviewAsAction } from "@/app/preview/actions";
import { cx } from "@/components/ui/basics";
import type { PreviewUserKey } from "@/lib/preview/db";

const VIEW_AS: { key: PreviewUserKey; label: string }[] = [
  { key: "admin", label: "Admin" },
  { key: "head", label: "Head" },
  { key: "staff1", label: "Staff" },
];

/** The bar across the top in preview mode (same 30px height as the demo banner). */
export function PreviewBar({ current }: { current: PreviewUserKey }) {
  return (
    <div className="sticky top-0 z-40 flex flex-wrap items-center justify-center gap-x-3 bg-tax-vat/10 px-4 py-1.5 text-[12px] leading-[18px] text-ink" data-testid="preview-banner">
      <span>
        <span className="font-semibold">PREVIEW</span>: fake demo data in memory. Nothing is saved or sent.
      </span>
      <form action={viewPreviewAsAction} className="flex items-center gap-1">
        <span className="text-muted">View as</span>
        {VIEW_AS.map((v) => (
          <button
            key={v.key}
            type="submit"
            name="as"
            value={v.key}
            aria-pressed={current === v.key}
            className={cx("rounded-[6px] px-1.5 leading-[18px]", current === v.key ? "bg-card font-semibold shadow-[0_0_0_1px_var(--color-line)]" : "text-muted hover:text-ink")}
          >
            {v.label}
          </button>
        ))}
      </form>
      <Link href="/setup" className="text-muted underline hover:text-ink">
        Connect Supabase
      </Link>
    </div>
  );
}

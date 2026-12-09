import type { ReactNode } from "react";
import { Card } from "@/components/ui/basics";

export function AuthCard({ title, subtitle, children, footer }: { title: string; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        <p className="mb-6 flex items-center justify-center gap-2.5">
          <span aria-hidden className="flex size-[30px] items-center justify-center rounded-[9px] bg-azure text-[14px] font-bold text-white">
            F
          </span>
          <span className="text-[17px] font-semibold tracking-tight">FinApt Tax</span>
        </p>
        <Card className="p-6">
          <h1 className="text-[18px] font-semibold">{title}</h1>
          {subtitle ? <p className="mt-1 text-[13px] text-muted">{subtitle}</p> : null}
          <div className="mt-5">{children}</div>
        </Card>
        {footer ? <div className="mt-4 text-center text-[13px] text-muted">{footer}</div> : null}
        <p className="mt-6 text-center text-[12px] text-faint">For FinApt Group staff only.</p>
      </div>
    </main>
  );
}

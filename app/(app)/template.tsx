import type { ReactNode } from "react";
import { PageEnter } from "@/components/motion/PageEnter";

/** Starts again on every page change, so each new page glides in (see PageEnter). */
export default function Template({ children }: { children: ReactNode }) {
  return <PageEnter>{children}</PageEnter>;
}

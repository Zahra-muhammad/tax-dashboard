"use server";

import { cookies } from "next/headers";
import { previewEnabled } from "@/lib/env";
import { isPreviewUserKey, PREVIEW_AS_COOKIE } from "@/lib/preview/db";

/** Preview bar: look at the app as the Admin, the Head of department or a Staff member. */
export async function viewPreviewAsAction(formData: FormData): Promise<void> {
  if (!previewEnabled()) return;
  const key = formData.get("as");
  if (!isPreviewUserKey(key)) return;
  (await cookies()).set(PREVIEW_AS_COOKIE, key, { path: "/", sameSite: "lax", httpOnly: true });
}

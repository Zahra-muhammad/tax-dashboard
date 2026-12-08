import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";

export default async function SettingsIndex() {
  const user = await getCurrentUser();
  redirect(user.role === "admin" ? "/settings/general" : "/settings/rules");
}

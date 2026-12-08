import type { Metadata } from "next";
import { z } from "zod";
import { updateUserAction } from "../actions";
import { NewUserForm } from "@/components/settings/forms";
import { Button, Card, CardHeader, NoAccess, Pill } from "@/components/ui/basics";
import { Select } from "@/components/ui/form";
import { ROLE_LABELS, ROLES } from "@/lib/auth/permissions";
import { userFor } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Users & roles" };

const rowSchema = z.object({
  id: z.uuid(),
  full_name: z.string(),
  email: z.string(),
  role: z.enum(ROLES),
  active: z.boolean(),
});

export default async function UsersPage() {
  const { user: me, allowed } = await userFor("settings-admin");
  if (!allowed) return <NoAccess area="Users & roles" who="the Admin" />;

  const supabase = await createClient();
  const { data, error } = await supabase.from("profiles").select("id, full_name, email, role, active").order("full_name");
  if (error) throw error;
  const users = z.array(rowSchema).parse(data ?? []);

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader title="Staff accounts" subtitle="Clients never get a login. Deactivate people who leave; accounts are never deleted." />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left">
            <thead className="border-b border-line text-[12px] text-muted">
              <tr>
                <th className="px-5 py-2.5 font-medium">Name</th>
                <th className="px-3 py-2.5 font-medium">Role</th>
                <th className="px-3 py-2.5 font-medium">Access</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className="border-b border-line last:border-0">
                  <td className="px-5 py-3">
                    <p className="font-medium">{u.full_name}</p>
                    <p className="text-[12px] text-muted">{u.email}</p>
                  </td>
                  <td className="px-3 py-3">
                    {u.id === me.id ? (
                      <span>{ROLE_LABELS[u.role]} (you)</span>
                    ) : (
                      <form action={updateUserAction} className="flex gap-2">
                        <input type="hidden" name="id" value={u.id} />
                        <Select name="role" defaultValue={u.role} aria-label={`Role for ${u.full_name}`} className="h-9 w-48">
                          {ROLES.map((r) => (
                            <option key={r} value={r}>
                              {ROLE_LABELS[r]}
                            </option>
                          ))}
                        </Select>
                        <Button type="submit" variant="secondary">
                          Save
                        </Button>
                      </form>
                    )}
                  </td>
                  <td className="px-3 py-3">
                    <div className="flex items-center gap-2">
                      {u.active ? <Pill tone="green">Active</Pill> : <Pill>Deactivated</Pill>}
                      {u.id !== me.id ? (
                        <form action={updateUserAction}>
                          <input type="hidden" name="id" value={u.id} />
                          <input type="hidden" name="active" value={u.active ? "false" : "true"} />
                          <Button type="submit" variant={u.active ? "danger" : "secondary"}>
                            {u.active ? "Deactivate" : "Reactivate"}
                          </Button>
                        </form>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <Card>
        <CardHeader title="Add a staff member" />
        <div className="px-5 py-5">
          <NewUserForm />
        </div>
      </Card>
    </div>
  );
}

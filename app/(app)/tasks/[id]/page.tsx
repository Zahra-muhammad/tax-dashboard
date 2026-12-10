import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ClientCrumbs, ClientIdentity, ClientTabs } from "@/components/clients/ClientProfileHeader";
import { WorkPicker } from "@/components/clients/WorkPicker";
import { TaskWork } from "@/components/tasks/TaskWork";
import { FormMessage } from "@/components/ui/form";
import { getCurrentUser } from "@/lib/auth/session";
import { loadClientWork, loadTask } from "@/lib/data/task-page";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Task" };

export default async function TaskPage({ params, searchParams }: PageProps<"/tasks/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  if (!z.uuid().safeParse(id).success) notFound();
  const user = await getCurrentUser();
  const supabase = await createClient();
  const t = await loadTask(supabase, id);
  if (!t) notFound();
  const work = await loadClientWork(supabase, t.client_id);

  return (
    <>
      {sp.created === "1" ? <div className="mb-4"><FormMessage tone="success">Task created. The checklist was copied from the service.</FormMessage></div> : null}

      {/* one client profile: this piece of work sits under the client's Services tab */}
      <ClientCrumbs
        client={{ id: t.client_id, ...t.client }}
        trail={[{ label: "Services", href: `/clients/${t.client_id}?tab=services&task=${id}` }, { label: t.period_label ? `${t.service.short_name} · ${t.period_label}` : t.service.short_name }]}
      />
      <ClientIdentity client={{ id: t.client_id, ...t.client }} compact />
      <ClientTabs clientId={t.client_id} current="services" taskId={id} />
      <WorkPicker work={work} current={id} hrefFor={(w) => `/tasks/${w}`} />
      <TaskWork task={t} user={user} />
    </>
  );
}

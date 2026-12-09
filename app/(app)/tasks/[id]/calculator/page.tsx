import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { CalculatorApp } from "@/components/calculator/CalculatorApp";
import { ClientCrumbs } from "@/components/clients/ClientProfileHeader";
import { getCurrentUser } from "@/lib/auth/session";
import { loadCalculatorPage } from "@/lib/data/calculator";
import { createClient } from "@/lib/supabase/server";
import { dubaiToday } from "@/lib/tax-rules/dates";

export const metadata: Metadata = { title: "Calculator" };
export const dynamic = "force-dynamic";

/**
 * The CT & VAT calculator (from calculator/) opened from a CT or VAT return task. It starts
 * with the client record's details, saves each change as a version on the task, and needs
 * the reviewer's approval before the return can be marked Filed.
 */
export default async function TaskCalculatorPage({ params }: PageProps<"/tasks/[id]/calculator">) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const user = await getCurrentUser();
  const supabase = await createClient();
  const data = await loadCalculatorPage(supabase, id);
  if (!data) notFound();
  const { task, type, current } = data;
  const canReview = user.role !== "staff" || user.id === task.reviewer_id;
  const versions = data.versions.map((v) => ({
    id: v.id,
    version: v.version,
    status: v.status,
    preparedByName: v.preparedByName,
    reviewedByName: v.reviewedByName,
    reviewedAt: v.reviewed_at,
    reviewComment: v.review_comment,
    createdAt: v.created_at,
  }));

  return (
    <>
      {/* part of the client's profile: its calculations are listed there too */}
      <ClientCrumbs
        client={{ id: task.client_id, legal_name: task.client.legal_name }}
        trail={[
          { label: "Calculations", href: `/clients/${task.client_id}?tab=calculations` },
          { label: task.period_label ? `${task.service.short_name} · ${task.period_label}` : task.service.short_name, href: `/tasks/${task.id}` },
          { label: "Calculator" },
        ]}
      />
      <CalculatorApp
        key={task.id}
        mode="task"
        rules={data.rules}
        today={dubaiToday()}
        userId={user.id}
        canReview={canReview}
        task={{ id: task.id, type, clientId: task.client_id, periodEnd: task.period_end, filed: task.filed_at !== null }}
        record={data.record}
        current={
          current
            ? {
                ...versions[0]!,
                preparedBy: current.prepared_by,
                workspace: current.workspace,
                documentIds: current.input_document_ids ?? [],
              }
            : null
        }
        versions={versions}
        documents={data.documents}
      />
    </>
  );
}

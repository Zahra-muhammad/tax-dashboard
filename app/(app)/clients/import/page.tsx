import type { Metadata } from "next";
import { ImportWizard } from "@/components/clients/ImportWizard";
import { PageHeader } from "@/components/ui/basics";
import { getCurrentUser } from "@/lib/auth/session";
import { loadPlanContext } from "@/lib/data/client-plan";
import { staffOptions } from "@/lib/data/lookups";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Bring in your clients" };
// a big file is saved in parts; each part can take a little while
export const maxDuration = 60;

export default async function ImportClientsPage() {
  await getCurrentUser();
  const supabase = await createClient();
  const [ctx, staff] = await Promise.all([loadPlanContext(supabase), staffOptions()]);
  return (
    <>
      <PageHeader
        title="Bring in your clients"
        description="Upload one Excel file with your clients, their services and their open work. You check everything before it is saved."
        actions={
          <a href="/api/import/template" className="inline-flex h-[34px] items-center rounded-[9px] border border-line-strong bg-card px-3 text-[12.5px] font-medium hover:bg-hover">
            Download the Excel template
          </a>
        }
      />
      <ImportWizard ctx={ctx} staff={staff.map((s) => ({ value: s.value, label: s.label }))} />
    </>
  );
}

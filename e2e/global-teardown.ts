/** After every browser test run: archive the test data, so the client list only shows the demo seed. */
import { projectKindApi } from "../scripts/lib/project-kind";
import { archiveTestData } from "../scripts/lib/test-data";
import { testAdmin } from "./test-data";

export default async function globalTeardown(): Promise<void> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  if (!url.startsWith("http") || url.includes("your-project-ref")) return; // no Supabase: nothing was made
  if ((await projectKindApi(testAdmin())) !== "test") return; // the run was refused: nothing was made
  const n = await archiveTestData(testAdmin());
  console.log(
    `\nTest data archived: ${n.clients} clients, ${n.tasks} tasks, ${n.documents} documents, ${n.contacts} contacts, ${n.communications} notes, ${n.proposals} proposals, ${n.invoices} invoice records, ${n.repeats} repeats.`,
  );
}

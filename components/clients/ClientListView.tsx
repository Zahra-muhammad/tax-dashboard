import Link from "next/link";
import type { ReactNode } from "react";
import { ButtonLink, Card, EmptyState, PageHeader, Pill } from "@/components/ui/basics";
import { Icon } from "@/components/ui/icons";
import { FormMessage, Input, Select } from "@/components/ui/form";
import type { ClientListFilters, ClientListRow } from "@/lib/clients/list";
import { CLIENT_STATUSES, STATUS_LABELS, STATUS_TONE, TAX_TREATMENT_LABELS, TAX_TREATMENTS, type ClientStatus } from "@/lib/clients/schema";
import { daysBetween, isIsoDate, type IsoDate } from "@/lib/tax-rules/dates";

const SERVICE_FILTERS = [
  ["", "Any service"],
  ["CT", "Corporate Tax"],
  ["VAT", "VAT"],
  ["TP", "Transfer Pricing"],
  ["EINV", "E-invoicing"],
] as const;

/**
 * The Clients list screen. Used by the real page (app/(app)/clients) and by
 * the preview (app/preview/clients), so both always look the same.
 */
export function ClientListView({
  rows,
  filters,
  owners,
  today,
  bulkActions,
  archivedNotice = false,
  deletedNotice = null,
}: {
  rows: ClientListRow[];
  filters: ClientListFilters;
  owners: { value: string; label: string }[];
  today: IsoDate;
  /** the "For the ticked clients" bar */
  bulkActions: ReactNode;
  archivedNotice?: boolean;
  /** how many clients were just deleted */
  deletedNotice?: number | null;
}) {
  const { q, status, treatment, owner, service } = filters;
  const expiringSoon = (d: string | null) => d !== null && isIsoDate(d) && daysBetween(today, d) <= 30;
  const filtered = Boolean(q || status || treatment || owner || service);

  // The tick boxes and "For the ticked clients" stay hidden until someone presses
  // "Select" (user, 9 Dec 2026: the list looked busy). Plain CSS, no script.
  return (
    <div className="group/sel">
      <PageHeader
        title="Clients"
        description="One record per client, typed once and reused everywhere."
        actions={
          <>
            <ButtonLink href="/clients/import">Import from Excel</ButtonLink>
            <a href="/api/clients/export" className="inline-flex h-9 items-center rounded-[10px] border border-line-strong bg-card px-3.5 text-[13px] font-medium hover:bg-hover">
              Export to Excel
            </a>
            <ButtonLink href="/clients/new" variant="primary">
              Add client
            </ButtonLink>
          </>
        }
      />
      {archivedNotice ? (
        <div className="mb-4">
          <FormMessage tone="success">The client was archived.</FormMessage>
        </div>
      ) : null}
      {deletedNotice ? (
        <div className="mb-4">
          <FormMessage tone="success">{deletedNotice === 1 ? "The client was deleted." : `${deletedNotice} clients were deleted.`}</FormMessage>
        </div>
      ) : null}

      <form className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1fr_1fr_auto]" role="search">
        <Input name="q" defaultValue={q} placeholder="Search name, TRN or licence no." aria-label="Search clients" />
        <Select name="status" defaultValue={status} aria-label="Status">
          <option value="">Any status</option>
          {CLIENT_STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABELS[s]}
            </option>
          ))}
        </Select>
        <Select name="treatment" defaultValue={treatment} aria-label="Tax treatment">
          <option value="">Any treatment</option>
          {TAX_TREATMENTS.map((t) => (
            <option key={t} value={t}>
              {TAX_TREATMENT_LABELS[t]}
            </option>
          ))}
        </Select>
        <Select name="owner" defaultValue={owner} aria-label="Owner">
          <option value="">Any owner</option>
          {owners.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
        <Select name="service" defaultValue={service} aria-label="Service">
          {SERVICE_FILTERS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </Select>
        <div className="flex gap-2">
          <button type="submit" className="h-9 rounded-[9px] bg-azure px-4 text-[12.5px] font-medium text-white hover:bg-azure-hover">
            Filter
          </button>
          {filtered ? (
            <Link href="/clients" className="flex h-9 items-center px-2 text-[12.5px] text-muted hover:text-ink">
              Clear
            </Link>
          ) : null}
          {rows.length ? (
            <label className="flex h-9 cursor-pointer items-center gap-1.5 rounded-[9px] border border-line-strong bg-card px-3 text-[12.5px] font-medium text-ink-2 select-none hover:bg-hover has-checked:border-ink has-checked:bg-ink has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-azure">
              {/* no name: it's never sent with the search */}
              <input id="select-clients" type="checkbox" className="sr-only" />
              <Icon name="check" size={14} />
              Select
            </label>
          ) : null}
        </div>
      </form>

      <Card>
        {rows.length === 0 ? (
          <EmptyState title={filtered ? "No clients match these filters" : "No clients yet"}>
            {filtered ? "Try a different search." : <>Bring in all your clients from one Excel file, or add them one by one. <ButtonLink href="/clients/import" variant="primary" className="mt-3">Import from Excel</ButtonLink></>}
          </EmptyState>
        ) : (
          <>
            <div className="hidden group-has-[#select-clients:checked]/sel:block">{bulkActions}</div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left">
                <thead className="border-b border-line text-[12px] text-muted">
                  <tr>
                    <th className="hidden w-10 px-5 py-2.5 group-has-[#select-clients:checked]/sel:table-cell">
                      <span className="sr-only">Select</span>
                    </th>
                    <th className="px-3 py-2.5 font-medium">Client</th>
                    <th className="px-3 py-2.5 font-medium">Status</th>
                    <th className="px-3 py-2.5 font-medium">Treatment</th>
                    <th className="px-3 py-2.5 font-medium">TRN</th>
                    <th className="px-3 py-2.5 font-medium">Emirates ID</th>
                    <th className="px-3 py-2.5 font-medium">Owner</th>
                    <th className="px-5 py-2.5 font-medium">Expiring</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const expiring = [
                      expiringSoon(r.trade_license_expiry) ? "Licence" : null,
                      expiringSoon(r.emirates_id_expiry) ? "Emirates ID" : null,
                      expiringSoon(r.passport_expiry) ? "Passport" : null,
                    ].filter(Boolean);
                    return (
                      <tr key={r.id} className="border-b border-line last:border-0 hover:bg-hover/50">
                        <td className="hidden px-5 py-3 group-has-[#select-clients:checked]/sel:table-cell">
                          <input type="checkbox" name="client_ids" value={r.id} form="bulk-form" aria-label={`Select ${r.legal_name}`} />
                        </td>
                        <td className="px-3 py-3">
                          <Link href={`/clients/${r.id}`} className="font-medium hover:underline">
                            {r.legal_name}
                          </Link>
                          {r.trade_license_no ? <p className="text-[12px] text-muted">{r.trade_license_no}</p> : null}
                        </td>
                        <td className="px-3 py-3">
                          <Pill tone={STATUS_TONE[r.status as ClientStatus]}>{STATUS_LABELS[r.status as ClientStatus]}</Pill>
                        </td>
                        <td className="px-3 py-3 text-[13px]">{r.tax_treatment ? r.tax_treatment.toUpperCase() : "—"}</td>
                        <td className="px-3 py-3 text-[12px] text-muted tabular-nums">
                          {r.ct_trn ? <div>CT {r.ct_trn}</div> : null}
                          {r.vat_trn ? <div>VAT {r.vat_trn}</div> : null}
                        </td>
                        <td className="px-3 py-3 text-[13px] tabular-nums">{r.emirates_id_masked ?? "—"}</td>
                        <td className="px-3 py-3 text-[13px]">{r.owner?.full_name ?? "—"}</td>
                        <td className="px-5 py-3">{expiring.length ? <Pill tone="amber">{expiring.join(", ")}</Pill> : null}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>
      <p className="mt-3 text-[12px] text-muted">{rows.length === 500 ? "Showing the first 500 clients. Use search to narrow down." : `${rows.length} clients`}</p>
    </div>
  );
}

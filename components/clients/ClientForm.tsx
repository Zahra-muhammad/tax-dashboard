"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState } from "react";
import { createClientAction, updateClientAction, type ClientFormState } from "@/app/(app)/clients/actions";
import { PLAN_CLIENT_FIELDS, ServicesPlanTab, type PlanClientFields } from "@/components/clients/ServicesPlanTab";
import { uploadDocument } from "@/components/documents/upload";
import { Button, cx } from "@/components/ui/basics";
import { Field, FormMessage, Input, Select } from "@/components/ui/form";
import type { PlanContext } from "@/lib/clients/plan";
import {
  CLIENT_STATUSES,
  CLIENT_TYPE_LABELS,
  CLIENT_TYPES,
  LEGAL_FORM_LABELS,
  LEGAL_FORMS,
  MONTHS,
  STATUS_LABELS,
  TAX_TREATMENT_LABELS,
  TAX_TREATMENTS,
} from "@/lib/clients/schema";

interface Option {
  value: string;
  label: string;
}

export interface ClientFormValues {
  id?: string;
  legal_name?: string;
  trade_name?: string | null;
  client_type?: string | null;
  legal_form?: string | null;
  trade_license_no?: string | null;
  trade_license_expiry?: string | null;
  emirates_id_masked?: string | null;
  emirates_id_expiry?: string | null;
  passport_masked?: string | null;
  passport_expiry?: string | null;
  ct_trn?: string | null;
  vat_trn?: string | null;
  financial_year_end_month?: number | null;
  financial_year_end_day?: number | null;
  tax_treatment?: string | null;
  vat_tax_period?: string | null;
  vat_period_start_month?: number | null;
  address?: string | null;
  status?: string;
  owner_id?: string | null;
  parent_client_id?: string | null;
  last_12m_revenue_fils?: number | null;
  last_12m_taxable_sales_fils?: number | null;
  notes?: string | null;
}

const TABS = [
  { key: "company", label: "Company", fields: ["legal_name", "trade_name", "client_type", "legal_form", "trade_license_no", "trade_license_expiry", "address", "status", "owner_id", "notes"] },
  { key: "identity", label: "Identity", fields: ["emirates_id_no", "emirates_id_expiry", "passport_no", "passport_expiry"] },
  { key: "tax", label: "Tax", fields: ["ct_trn", "vat_trn", "financial_year_end_month", "financial_year_end_day", "tax_treatment", "vat_tax_period", "vat_period_start_month", "last_12m_revenue_aed", "last_12m_taxable_sales_aed"] },
  { key: "contacts", label: "Contacts", fields: [] },
  { key: "group", label: "Group", fields: ["parent_client_id"] },
  // new clients only: the services they take, and the plan of work they create
  { key: "plan", label: "Services & plan", fields: ["plan"] },
] as const;

const aed = (fils: number | null | undefined) => (fils == null ? "" : String(fils / 100));
const str = (v: string | number | null | undefined) => (v == null ? "" : String(v));

/**
 * Yellow boxes (brief §2): a field that still needs an answer from staff is yellow
 * until it is answered. The form's onInput/onChange keeps data-empty up to date;
 * the colour itself is one CSS rule in app/globals.css.
 */
type NeedsAnswer = { "data-needs-answer": ""; "data-empty": "true" | "false" };
const need = (initialValue: unknown): NeedsAnswer => ({
  "data-needs-answer": "",
  "data-empty": initialValue === null || initialValue === undefined || String(initialValue).trim() === "" ? "true" : "false",
});
function markAnswered(e: { target: EventTarget | null }) {
  const el = e.target;
  if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement)) return;
  if (!el.hasAttribute("data-needs-answer")) return;
  el.dataset.empty = el.value.trim() === "" ? "true" : "false";
}

export function ClientForm({
  initial,
  owners,
  clients,
  canChangeOwner,
  planContext,
}: {
  initial?: ClientFormValues;
  owners: Option[];
  clients: Option[];
  canChangeOwner: boolean;
  /** "Add client" only: the services, tax rules and holidays the plan is worked out from */
  planContext?: PlanContext;
}) {
  const editing = Boolean(initial?.id);
  const router = useRouter();
  const [state, action, pending] = useActionState<ClientFormState, FormData>(editing ? updateClientAction : createClientAction, {});
  const [tab, setTab] = useState<string>("company");
  const [identityChanged, setIdentityChanged] = useState(!editing);
  const [files, setFiles] = useState<Record<string, File | null>>({});
  const [uploadNote, setUploadNote] = useState<string | null>(null);
  const [contactRows, setContactRows] = useState(editing ? 0 : 1);
  const tabs = TABS.filter((t) => t.key !== "plan" || (!editing && planContext));
  // the Tax tab fields the plan depends on (year end, VAT period), kept up to date as staff type
  const [planFields, setPlanFields] = useState<PlanClientFields>({
    financial_year_end_month: str(initial?.financial_year_end_month),
    financial_year_end_day: str(initial?.financial_year_end_day),
    vat_tax_period: str(initial?.vat_tax_period),
    vat_period_start_month: str(initial?.vat_period_start_month),
  });
  const onFieldChange = (e: { target: EventTarget | null }) => {
    markAnswered(e);
    const el = e.target;
    if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement)) return;
    const name = el.name as keyof PlanClientFields;
    if (PLAN_CLIENT_FIELDS.includes(name)) setPlanFields((f) => (f[name] === el.value ? f : { ...f, [name]: el.value }));
  };

  // jump to the first tab with an error when a new result comes back
  const [seenState, setSeenState] = useState(state);
  if (seenState !== state) {
    setSeenState(state);
    const bad = tabs.find((t) => t.fields.some((f) => state.fieldErrors?.[f]));
    if (bad) setTab(bad.key);
  }

  // new client saved: upload the attached copies, then open the client (or the proposal builder)
  useEffect(() => {
    const clientId = state.clientId;
    if (!clientId) return;
    (async () => {
      const failed: string[] = [];
      const plan: [string, "Emirates ID" | "Passport" | "MOA" | "AOA" | "Trade License", string | null][] = [
        ["file_emirates_id", "Emirates ID", "emirates_id_expiry"],
        ["file_passport", "Passport", "passport_expiry"],
        ["file_moa", "MOA", null],
        ["file_aoa", "AOA", null],
        ["file_trade_license", "Trade License", "trade_license_expiry"],
      ];
      for (const [key, docType, expiryField] of plan) {
        const file = files[key];
        if (!file) continue;
        setUploadNote(`Uploading ${docType}…`);
        const expiry = expiryField ? (document.getElementById(expiryField) as HTMLInputElement | null)?.value || null : null;
        const result = await uploadDocument(file, { clientId, docType, expiryDate: expiry });
        if ("error" in result) failed.push(`${docType}: ${result.error}`);
      }
      const next = state.next ?? `/clients/${clientId}?created=1`;
      router.push(`${next}${failed.length ? `&upload_failed=${encodeURIComponent(failed.join("; "))}` : ""}`);
    })();
  }, [state.clientId, state.next, files, router]);

  const err = (k: string) => state.fieldErrors?.[k];
  const fileInput = (key: string, label: string) => (
    <Field label={label} htmlFor={key} hint="PDF or image, up to 25 MB">
      <Input id={key} type="file" accept=".pdf,image/*" className="pt-1.5" onChange={(e) => setFiles((f) => ({ ...f, [key]: e.target.files?.[0] ?? null }))} />
    </Field>
  );

  return (
    <form action={action} noValidate className="space-y-5" onInput={onFieldChange} onChange={onFieldChange}>
      {initial?.id ? <input type="hidden" name="id" value={initial.id} /> : null}
      <input type="hidden" name="identity_changed" value={identityChanged ? "true" : "false"} />
      {state.error ? <FormMessage tone="error">{state.error}</FormMessage> : null}
      {uploadNote ? <FormMessage tone="info">{uploadNote}</FormMessage> : null}
      <p className="flex items-center gap-2 text-[12.5px] text-muted">
        <span aria-hidden className="inline-block size-3 rounded-[4px] border border-yellow-line bg-yellow-bg" />
        Yellow fields still need an answer. They turn white once filled in.
      </p>

      <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-line">
        {tabs.map((t) => {
          const hasError = t.fields.some((f) => state.fieldErrors?.[f]);
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={tab === t.key}
              onClick={() => setTab(t.key)}
              className={cx(
                "-mb-px border-b-2 px-3 py-2 text-[13px] whitespace-nowrap",
                tab === t.key ? "border-ink font-medium" : "border-transparent text-muted hover:text-ink",
                hasError && "text-red-fg",
              )}
            >
              {t.label}
              {hasError ? " •" : ""}
            </button>
          );
        })}
      </div>

      {/* Company */}
      <div hidden={tab !== "company"} className="grid gap-4 sm:grid-cols-2">
        <Field label="Legal name" htmlFor="legal_name" error={err("legal_name")}>
          <Input id="legal_name" name="legal_name" defaultValue={str(initial?.legal_name)} required {...need(initial?.legal_name)} />
        </Field>
        <Field label="Trade name" htmlFor="trade_name" error={err("trade_name")}>
          <Input id="trade_name" name="trade_name" defaultValue={str(initial?.trade_name)} />
        </Field>
        <Field label="Licence type" htmlFor="client_type" error={err("client_type")}>
          <Select id="client_type" name="client_type" defaultValue={str(initial?.client_type)} {...need(initial?.client_type)}>
            <option value="">Not set</option>
            {CLIENT_TYPES.map((t) => (
              <option key={t} value={t}>
                {CLIENT_TYPE_LABELS[t]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Person type (Corporate Tax)" htmlFor="legal_form" error={err("legal_form")}>
          <Select id="legal_form" name="legal_form" defaultValue={str(initial?.legal_form)} {...need(initial?.legal_form)}>
            <option value="">Not set</option>
            {LEGAL_FORMS.map((t) => (
              <option key={t} value={t}>
                {LEGAL_FORM_LABELS[t]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Trade licence number" htmlFor="trade_license_no" error={err("trade_license_no")}>
          <Input id="trade_license_no" name="trade_license_no" defaultValue={str(initial?.trade_license_no)} {...need(initial?.trade_license_no)} />
        </Field>
        <Field label="Trade licence expiry" htmlFor="trade_license_expiry" error={err("trade_license_expiry")}>
          <Input id="trade_license_expiry" name="trade_license_expiry" type="date" defaultValue={str(initial?.trade_license_expiry)} {...need(initial?.trade_license_expiry)} />
        </Field>
        <Field label="Status" htmlFor="status" error={err("status")}>
          <Select id="status" name="status" defaultValue={initial?.status ?? "onboarding"}>
            {CLIENT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABELS[s]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Owner (staff)" htmlFor="owner_id" error={err("owner_id")} hint={canChangeOwner ? undefined : "Only the Head of department or Admin can change the owner."}>
          <Select id="owner_id" name="owner_id" defaultValue={str(initial?.owner_id)} disabled={editing && !canChangeOwner} {...need(initial?.owner_id)}>
            <option value="">{editing ? "Not set" : "Me"}</option>
            {owners.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
        </Field>
        {editing && !canChangeOwner ? <input type="hidden" name="owner_id" value={str(initial?.owner_id)} /> : null}
        <div className="sm:col-span-2">
          <Field label="Address" htmlFor="address" error={err("address")}>
            <Input id="address" name="address" defaultValue={str(initial?.address)} {...need(initial?.address)} />
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Field label="Notes" htmlFor="notes" error={err("notes")}>
            <textarea id="notes" name="notes" rows={3} defaultValue={str(initial?.notes)} className="w-full rounded-[10px] border border-line-strong bg-card p-3 text-[14px] focus:border-ink focus:outline-none" />
          </Field>
        </div>
        {!editing ? <div className="sm:col-span-2">{fileInput("file_trade_license", "Trade licence copy (optional)")}</div> : null}
      </div>

      {/* Identity */}
      <div hidden={tab !== "identity"} className="space-y-4">
        {editing && !identityChanged ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-line bg-canvas px-4 py-3 text-[13px]">
            <span>
              Emirates ID {initial?.emirates_id_masked ?? "not set"} · Passport {initial?.passport_masked ?? "not set"}
            </span>
            <Button type="button" variant="secondary" onClick={() => setIdentityChanged(true)}>
              Replace numbers
            </Button>
          </div>
        ) : null}
        <div className="grid gap-4 sm:grid-cols-2">
          {identityChanged ? (
            <Field label="Emirates ID number" htmlFor="emirates_id_no" hint="784-YYYY-NNNNNNN-N. Stored securely; lists show it masked." error={err("emirates_id_no")}>
              <Input id="emirates_id_no" name="emirates_id_no" autoComplete="off" {...need(initial?.emirates_id_masked)} />
            </Field>
          ) : null}
          <Field label="Emirates ID expiry" htmlFor="emirates_id_expiry" error={err("emirates_id_expiry")}>
            <Input id="emirates_id_expiry" name="emirates_id_expiry" type="date" defaultValue={str(initial?.emirates_id_expiry)} {...need(initial?.emirates_id_expiry)} />
          </Field>
          {identityChanged ? (
            <Field label="Passport number" htmlFor="passport_no" error={err("passport_no")}>
              <Input id="passport_no" name="passport_no" autoComplete="off" {...need(initial?.passport_masked)} />
            </Field>
          ) : null}
          <Field label="Passport expiry" htmlFor="passport_expiry" error={err("passport_expiry")}>
            <Input id="passport_expiry" name="passport_expiry" type="date" defaultValue={str(initial?.passport_expiry)} {...need(initial?.passport_expiry)} />
          </Field>
        </div>
        {!editing ? (
          <div className="grid gap-4 sm:grid-cols-2">
            {fileInput("file_emirates_id", "Emirates ID copy")}
            {fileInput("file_passport", "Passport copy")}
            {fileInput("file_moa", "MOA (Memorandum of Association)")}
            {fileInput("file_aoa", "AOA (Articles of Association)")}
          </div>
        ) : (
          <p className="text-[13px] text-muted">Upload copies (Emirates ID, passport, MOA, AOA) on the client&apos;s Documents tab.</p>
        )}
      </div>

      {/* Tax */}
      <div hidden={tab !== "tax"} className="grid gap-4 sm:grid-cols-2">
        <Field label="Corporate Tax TRN" htmlFor="ct_trn" hint="15 digits" error={err("ct_trn")}>
          <Input id="ct_trn" name="ct_trn" inputMode="numeric" defaultValue={str(initial?.ct_trn)} {...need(initial?.ct_trn)} />
        </Field>
        <Field label="VAT TRN" htmlFor="vat_trn" hint="15 digits" error={err("vat_trn")}>
          <Input id="vat_trn" name="vat_trn" inputMode="numeric" defaultValue={str(initial?.vat_trn)} />
        </Field>
        <Field label="Financial year end: month" htmlFor="financial_year_end_month" error={err("financial_year_end_month")}>
          <Select id="financial_year_end_month" name="financial_year_end_month" defaultValue={str(initial?.financial_year_end_month)} {...need(initial?.financial_year_end_month)}>
            <option value="">Not set</option>
            {MONTHS.map((m, i) => (
              <option key={m} value={i + 1}>
                {m}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Financial year end: day" htmlFor="financial_year_end_day" hint="e.g. 31. For February use 29 (= last day)." error={err("financial_year_end_day")}>
          <Input id="financial_year_end_day" name="financial_year_end_day" inputMode="numeric" defaultValue={str(initial?.financial_year_end_day)} {...need(initial?.financial_year_end_day)} />
        </Field>
        <Field label="Tax treatment" htmlFor="tax_treatment" error={err("tax_treatment")}>
          <Select id="tax_treatment" name="tax_treatment" defaultValue={str(initial?.tax_treatment)} {...need(initial?.tax_treatment)}>
            <option value="">Not set</option>
            {TAX_TREATMENTS.map((t) => (
              <option key={t} value={t}>
                {TAX_TREATMENT_LABELS[t]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="VAT tax period" htmlFor="vat_tax_period" error={err("vat_tax_period")}>
          <Select id="vat_tax_period" name="vat_tax_period" defaultValue={str(initial?.vat_tax_period)}>
            <option value="">Not VAT registered</option>
            <option value="monthly">Monthly</option>
            <option value="quarterly">Quarterly</option>
          </Select>
        </Field>
        <Field label="VAT periods start in" htmlFor="vat_period_start_month" hint="The client's own FTA periods, e.g. February for Feb–Apr, May–Jul…" error={err("vat_period_start_month")}>
          <Select id="vat_period_start_month" name="vat_period_start_month" defaultValue={str(initial?.vat_period_start_month)}>
            <option value="">Not set</option>
            {MONTHS.map((m, i) => (
              <option key={m} value={i + 1}>
                {m}
              </option>
            ))}
          </Select>
        </Field>
        <div />
        <Field label="Revenue, last 12 months (AED)" htmlFor="last_12m_revenue_aed" hint="Used for the Small Business Relief warning" error={err("last_12m_revenue_aed")}>
          <Input id="last_12m_revenue_aed" name="last_12m_revenue_aed" inputMode="decimal" defaultValue={aed(initial?.last_12m_revenue_fils)} />
        </Field>
        <Field label="Taxable sales, last 12 months (AED)" htmlFor="last_12m_taxable_sales_aed" hint="Used for the VAT registration warning" error={err("last_12m_taxable_sales_aed")}>
          <Input id="last_12m_taxable_sales_aed" name="last_12m_taxable_sales_aed" inputMode="decimal" defaultValue={aed(initial?.last_12m_taxable_sales_fils)} />
        </Field>
      </div>

      {/* Contacts */}
      <div hidden={tab !== "contacts"} className="space-y-4">
        {editing ? (
          <p className="text-[13px] text-muted">Add and manage contacts on the client page.</p>
        ) : (
          <>
            {Array.from({ length: contactRows }, (_, i) => (
              <div key={i} className="grid gap-3 rounded-[10px] border border-line p-4 sm:grid-cols-2">
                <Field label="Name" htmlFor={`contact_name_${i}`}>
                  <Input id={`contact_name_${i}`} name="contact_name" />
                </Field>
                <Field label="Role" htmlFor={`contact_role_${i}`}>
                  <Input id={`contact_role_${i}`} name="contact_role" placeholder="e.g. Finance manager" />
                </Field>
                <Field label="Email" htmlFor={`contact_email_${i}`}>
                  <Input id={`contact_email_${i}`} name="contact_email" type="email" />
                </Field>
                <Field label="Phone" htmlFor={`contact_phone_${i}`}>
                  <Input id={`contact_phone_${i}`} name="contact_phone" />
                </Field>
                <label className="flex items-center gap-2 text-[13px]">
                  <input type="radio" name="contact_primary" value={i} defaultChecked={i === 0} /> Main contact (receives emails)
                </label>
              </div>
            ))}
            {contactRows < 5 ? (
              <Button type="button" variant="secondary" onClick={() => setContactRows((n) => n + 1)}>
                Add another contact
              </Button>
            ) : null}
          </>
        )}
      </div>

      {/* Group */}
      <div hidden={tab !== "group"} className="grid gap-4 sm:grid-cols-2">
        <Field label="Parent company (linked group)" htmlFor="parent_client_id" error={err("parent_client_id")}>
          <Select id="parent_client_id" name="parent_client_id" defaultValue={str(initial?.parent_client_id)}>
            <option value="">None</option>
            {clients
              .filter((c) => c.value !== initial?.id)
              .map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
          </Select>
        </Field>
      </div>

      {/* Services & plan (new clients only) */}
      {!editing && planContext ? (
        <div hidden={tab !== "plan"}>
          <ServicesPlanTab ctx={planContext} staff={owners} client={planFields} serverErrors={err("plan")} onGoToTax={() => setTab("tax")} />
        </div>
      ) : null}

      <div className="flex gap-2 border-t border-line pt-5">
        <Button type="submit" disabled={pending || Boolean(uploadNote)}>
          {pending ? "Saving…" : editing ? "Save changes" : "Add client"}
        </Button>
      </div>
    </form>
  );
}

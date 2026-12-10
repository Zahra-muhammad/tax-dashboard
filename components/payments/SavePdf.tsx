import { cx } from "@/components/ui/basics";
import { Icon } from "@/components/ui/icons";

/**
 * Saves an invoice or a credit note as a PDF on the computer. An invoice without a number yet is
 * saved as a draft, marked "not a tax invoice".
 */
export function SavePdf({ invoiceId, no, creditNoteId, button = false }: { invoiceId: string; no: string | null; creditNoteId?: string; button?: boolean }) {
  const href = `/api/invoices/${invoiceId}/pdf?save=1${creditNoteId ? `&credit_note=${creditNoteId}` : ""}`;
  return (
    <a
      href={href}
      download
      className={cx(
        "inline-flex items-center gap-1.5 font-medium",
        button ? "h-[34px] rounded-[10px] border border-line-strong bg-card px-3.5 text-[12.5px] hover:bg-hover" : "text-azure-strong hover:underline",
      )}
    >
      <Icon name="download" size={button ? 15 : 14} />
      {button ? (no ? "Save as PDF" : "Save draft PDF") : "Save"}
      {button ? null : <span className="sr-only">{no ? ` ${no} as PDF` : " draft as PDF"}</span>}
    </a>
  );
}

/**
 * Yellow boxes (brief §2): a field that still needs an answer from staff is yellow
 * until it is answered. The form's onInput/onChange keeps data-empty up to date;
 * the colour itself is one CSS rule in app/globals.css. Used by the client form and the
 * proposal's document details.
 */
export type NeedsAnswer = { "data-needs-answer": ""; "data-empty": "true" | "false" };
export const need = (initialValue: unknown): NeedsAnswer => ({
  "data-needs-answer": "",
  "data-empty": initialValue === null || initialValue === undefined || String(initialValue).trim() === "" ? "true" : "false",
});
export function markAnswered(e: { target: EventTarget | null }) {
  const el = e.target;
  if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement)) return;
  if (!el.hasAttribute("data-needs-answer")) return;
  el.dataset.empty = el.value.trim() === "" ? "true" : "false";
}

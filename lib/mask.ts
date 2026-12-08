/**
 * Masking for identity numbers shown in lists (UAE Personal Data Protection Law).
 * Same rules as public.mask_identity_number() in the database.
 *   Emirates ID 784-1990-1234567-1 -> 784-****-****-71
 *   Passport    N1234567           -> ******567
 */
function clean(value: string): string {
  return value.replace(/[^0-9A-Za-z]/g, "");
}

export function maskEmiratesId(value: string | null | undefined): string | null {
  if (value == null) return null;
  const v = clean(value);
  if (v.length < 6) return "****";
  return `${v.slice(0, 3)}-****-****-${v.slice(-2)}`;
}

export function maskPassport(value: string | null | undefined): string | null {
  if (value == null) return null;
  const v = clean(value);
  if (v.length < 6) return "****";
  return `******${v.slice(-3)}`;
}

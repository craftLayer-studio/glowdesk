/** GST on salon services, 5% without input credit since 22 September 2025. Set by law, so the owner cannot change it. */
export const SALON_SERVICE_GST_PERCENT = 5;

const GSTIN_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

export const normaliseGstin = (value: string): string => value.trim().toUpperCase();

/** Format and check digit of a GSTIN. It does not prove the number is registered. */
export function isValidGstin(value: string): boolean {
  const gstin = normaliseGstin(value);
  if (!GSTIN_RE.test(gstin)) return false;
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const product = GSTIN_CHARS.indexOf(gstin[i]) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return GSTIN_CHARS[(36 - (sum % 36)) % 36] === gstin[14];
}

/** The one place that decides the tax on a new bill: a salon without a valid GSTIN may not collect GST. */
export function serviceGstPercent(gstin: string): number {
  return isValidGstin(gstin) ? SALON_SERVICE_GST_PERCENT : 0;
}

export type BillHeading = "Bill" | "Tax invoice";

export function billHeading(gstin: string): BillHeading {
  return isValidGstin(gstin) ? "Tax invoice" : "Bill";
}

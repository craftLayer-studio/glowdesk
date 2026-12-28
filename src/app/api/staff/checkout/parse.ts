import { MAX_PAYMENTS, PAYMENT_METHODS, type ManualDiscount, type PaymentPart } from "@/domain";
import { BadRequest, bool, idList, int, oneOf, optInt, optStr, str } from "@/server/http";
import { MAX_TIP_PAISE, type CheckoutInput } from "@/server/store";

type Body = Record<string, unknown>;

function section(b: Body, key: string): Body | undefined {
  const v = b[key];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== "object" || Array.isArray(v)) throw new BadRequest(`${key} must be an object`);
  return v as Body;
}

function parsePayments(b: Body): PaymentPart[] | undefined {
  const v = b.payments;
  if (v === undefined || v === null) return undefined;
  if (!Array.isArray(v) || v.length > MAX_PAYMENTS) throw new BadRequest(`payments must be a list of up to ${MAX_PAYMENTS}`);
  return v.map((row) => {
    const p = section({ payment: row }, "payment");
    if (!p) throw new BadRequest("payments must be a list of objects");
    return { method: oneOf(p, "method", PAYMENT_METHODS), amountPaise: int(p, "amountPaise", 1), upiRefLast4: optStr(p, "upiRefLast4", 4) };
  });
}

function parseDiscount(b: Body): ManualDiscount | undefined {
  const d = section(b, "discount");
  if (!d) return undefined;
  return oneOf(d, "kind", ["amount", "percent"] as const) === "amount" ? { kind: "amount", paise: int(d, "paise") } : { kind: "percent", percent: int(d, "percent", 0, 100) };
}

function parseLineStylists(b: Body): (string | null)[] | undefined {
  const v = b.lineStylistIds;
  if (v === undefined || v === null) return undefined;
  if (!Array.isArray(v) || v.length > 10 || v.some((x) => x !== null && (typeof x !== "string" || x.length > 64))) throw new BadRequest("lineStylistIds must be a list of ids");
  return v as (string | null)[];
}

export function parseCheckout(b: Body): CheckoutInput {
  const tip = section(b, "tip");
  return {
    customerId: str(b, "customerId", 64),
    stylistId: str(b, "stylistId", 64),
    serviceIds: idList(b, "serviceIds"),
    lineStylistIds: parseLineStylists(b),
    method: oneOf(b, "method", PAYMENT_METHODS),
    payments: parsePayments(b),
    duePaise: optInt(b, "duePaise") ?? undefined,
    allowOverLimit: bool(b, "allowOverLimit"),
    discount: parseDiscount(b),
    tip: tip ? { paise: int(tip, "paise", 1, MAX_TIP_PAISE), method: oneOf(tip, "method", ["cash", "upi", "card"] as const), stylistId: optStr(tip, "stylistId", 64) } : undefined,
    appointmentId: optStr(b, "appointmentId", 64),
    queueEntryId: optStr(b, "queueEntryId", 64),
    receivedPaise: optInt(b, "receivedPaise") ?? undefined,
    awaitUpi: bool(b, "awaitUpi"),
  };
}

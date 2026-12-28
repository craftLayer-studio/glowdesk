import { BillError, type PaymentMethod } from "./bill";
import { formatINR, type Paise } from "./money";

/** Most people pay one way. Two people sharing a bill, each part cash and part UPI, is the longest real case. */
export const MAX_PAYMENTS = 4;

export const METHOD_LABEL: Record<PaymentMethod, string> = { cash: "cash", upi: "UPI", card: "card", wallet: "wallet" };

/** One part of the money for a bill. */
export interface PaymentPart {
  method: PaymentMethod;
  amountPaise: Paise;
  /** Last 4 digits of the UPI reference, when staff typed them. */
  upiRefLast4?: string;
}

/** The whole amount by one method. Nothing to pay means no payment. */
export function singlePayment(method: PaymentMethod, amountPaise: Paise): PaymentPart[] {
  return amountPaise > 0 ? [{ method, amountPaise }] : [];
}

export function sumByMethod(parts: readonly PaymentPart[], method: PaymentMethod): Paise {
  return parts.reduce((s, p) => s + (p.method === method ? p.amountPaise : 0), 0);
}

/** Payments plus dues must be exactly the bill total, and a wallet can only pay what it holds. */
export function checkTender(input: {
  total: Paise;
  payments: readonly PaymentPart[];
  duePaise: Paise;
  /** Money in the client's membership wallet. Null: no active membership. */
  walletBalance: Paise | null;
}): void {
  const { total, payments, duePaise, walletBalance } = input;
  if (payments.length > MAX_PAYMENTS) throw new BillError(`Use at most ${MAX_PAYMENTS} payments for one bill`);
  if (payments.some((p) => !Number.isInteger(p.amountPaise) || p.amountPaise <= 0)) throw new BillError("Every payment needs an amount above ₹0");
  if (!Number.isInteger(duePaise) || duePaise < 0) throw new BillError("The amount to pay later is not right");
  if (payments.some((p) => p.upiRefLast4 && !/^\d{4}$/.test(p.upiRefLast4))) throw new BillError("Type the last 4 digits of the UPI reference, or leave it empty");
  const sum = payments.reduce((s, p) => s + p.amountPaise, 0) + duePaise;
  if (sum !== total) throw new BillError(`The payments add up to ${formatINR(sum)}, but the bill is ${formatINR(total)}`);
  const wallet = sumByMethod(payments, "wallet");
  if (wallet > 0 && walletBalance === null) throw new BillError("Client has no active membership wallet");
  if (wallet > (walletBalance ?? 0)) throw new BillError(`The wallet has only ${formatINR(walletBalance ?? 0)}. Use Split to take the rest another way`);
}

/** How a bill was paid, in words: "₹200 cash + ₹300 UPI, ₹100 to pay later". */
export function tenderText(payments: readonly PaymentPart[], duePaise: Paise): string {
  const paid = payments.length === 1 && duePaise === 0 ? `paid by ${METHOD_LABEL[payments[0].method]}` : payments.map((p) => `${formatINR(p.amountPaise)} ${METHOD_LABEL[p.method]}`).join(" + ");
  const due = duePaise > 0 ? `${formatINR(duePaise)} to pay later` : "";
  return [paid, due].filter(Boolean).join(", ") || "nothing to pay";
}

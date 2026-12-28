import type { PaymentMethod } from "./bill";
import { formatINR, type Paise } from "./money";
import { formatDayIST, formatTimeIST } from "./time";

/** Above this difference somebody has to write why (estimate). */
export const DIFFERENCE_NEEDS_NOTE_PAISE = 10_000;

export const EXPENSE_TYPES = ["supplies", "tea", "rent", "repairs", "owner", "other"] as const;
export type ExpenseType = (typeof EXPENSE_TYPES)[number];
export const EXPENSE_TYPE_LABEL: Record<ExpenseType, string> = {
  supplies: "Products and supplies",
  tea: "Tea and snacks",
  rent: "Rent and electricity",
  repairs: "Repairs",
  owner: "Taken by the owner or put in the bank",
  other: "Something else",
};

export const MONEY_OUT_KINDS = ["expense", "advance", "pay", "tip"] as const;
export type MoneyOutKind = (typeof MONEY_OUT_KINDS)[number];
export const MONEY_OUT_LABEL: Record<MoneyOutKind, string> = { expense: "Shop expense", advance: "Advance", pay: "Pay", tip: "Tip handed over" };

export interface MoneyIn {
  kind: "bill" | "plan_sale" | "due";
  method: PaymentMethod;
  /** Below zero: money given back to a client. */
  amount: Paise;
}

export interface MoneyOut {
  kind: MoneyOutKind;
  method: Exclude<PaymentMethod, "wallet">;
  /** Below zero: this entry corrects an earlier one. */
  amount: Paise;
}

/** What went in and out of the drawer. Cash only. */
export interface CashBook {
  bills: Paise;
  planSales: Paise;
  dues: Paise;
  givenBack: Paise;
  expenses: Paise;
  /** Advances and pay. */
  staff: Paise;
  tips: Paise;
}

const sumOf = <T extends { amount: Paise }>(rows: readonly T[], isWanted: (row: T) => boolean): Paise => rows.reduce((s, r) => s + (isWanted(r) ? r.amount : 0), 0);

export function cashBook(ins: readonly MoneyIn[], outs: readonly MoneyOut[]): CashBook {
  const cashIn = ins.filter((i) => i.method === "cash");
  const cashOut = outs.filter((o) => o.method === "cash");
  return {
    bills: sumOf(cashIn, (i) => i.kind === "bill" && i.amount > 0),
    planSales: sumOf(cashIn, (i) => i.kind === "plan_sale" && i.amount > 0),
    dues: sumOf(cashIn, (i) => i.kind === "due" && i.amount > 0),
    givenBack: Math.abs(sumOf(cashIn, (i) => i.amount < 0)),
    expenses: sumOf(cashOut, (o) => o.kind === "expense"),
    staff: sumOf(cashOut, (o) => o.kind === "advance" || o.kind === "pay"),
    tips: sumOf(cashOut, (o) => o.kind === "tip"),
  };
}

/** What must be in the drawer now. */
export function expectedCash(openingFloat: Paise, book: CashBook): Paise {
  return openingFloat + book.bills + book.planSales + book.dues - book.givenBack - book.expenses - book.staff - book.tips;
}

/** Money received and money given back, per method. */
export function byMethod(ins: readonly MoneyIn[]): { received: Record<PaymentMethod, Paise>; givenBack: Record<PaymentMethod, Paise> } {
  const each = (pick: (method: PaymentMethod) => Paise): Record<PaymentMethod, Paise> => ({ cash: pick("cash"), upi: pick("upi"), card: pick("card"), wallet: pick("wallet") });
  return {
    received: each((m) => sumOf(ins, (i) => i.method === m && i.amount > 0)),
    givenBack: each((m) => Math.abs(sumOf(ins, (i) => i.method === m && i.amount < 0))),
  };
}

export const needsNote = (difference: Paise): boolean => Math.abs(difference) > DIFFERENCE_NEEDS_NOTE_PAISE;

export function differenceText(difference: Paise): string {
  if (difference === 0) return "The cash matches";
  return difference < 0 ? `${formatINR(-difference)} is missing` : `${formatINR(difference)} too much`;
}

/** Everything the close screen shows, saved with the close as it was then. */
export interface DayTotals {
  cash: CashBook;
  received: Record<PaymentMethod, Paise>;
  givenBack: Record<PaymentMethod, Paise>;
  /** Tips that came to the shop by UPI or card and belong to the barbers. */
  tips: { upi: Paise; card: Paise };
  bills: { count: number; totalPaise: Paise };
  cancelled: { count: number; totalPaise: Paise };
  discountPaise: Paise;
  dues: { given: Paise; collected: Paise; writtenOff: Paise };
  barbers: { stylistId: string; name: string; bills: number; totalPaise: Paise }[];
  waiting: { count: number; totalPaise: Paise };
}

export interface CloseSummary {
  shopName: string;
  at: number;
  expected: Paise;
  counted: Paise;
  note: string;
  totals: DayTotals;
}

/** The text for an owner who is away. A person sends it. */
export function closeText(c: CloseSummary): string {
  const t = c.totals;
  const upi = t.received.upi + t.tips.upi;
  const lines = [
    `${c.shopName}, day close ${formatDayIST(c.at)}, ${formatTimeIST(c.at)}`,
    `Bills: ${t.bills.count}, ${formatINR(t.bills.totalPaise)}`,
    `Cash ${formatINR(t.received.cash)}, UPI ${formatINR(upi)}, card ${formatINR(t.received.card + t.tips.card)}`,
    t.cash.expenses !== 0 || t.cash.staff !== 0 ? `Cash paid out: expenses ${formatINR(t.cash.expenses)}, staff ${formatINR(t.cash.staff)}` : "",
    t.dues.given > 0 || t.dues.collected > 0 ? `Dues: ${formatINR(t.dues.given)} given, ${formatINR(t.dues.collected)} collected` : "",
    t.cancelled.count > 0 ? `Cancelled bills: ${t.cancelled.count}, ${formatINR(t.cancelled.totalPaise)}` : "",
    `Cash in the drawer: expected ${formatINR(c.expected)}, counted ${formatINR(c.counted)}. ${differenceText(c.counted - c.expected)}.`,
    c.note ? `Note: ${c.note}` : "",
  ];
  return lines.filter(Boolean).join("\n");
}

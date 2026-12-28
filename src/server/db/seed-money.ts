import type { DB } from "./client";
import * as t from "./schema";
import { newId } from "../store/ids";

type VisitRow = typeof t.visits.$inferInsert;

/** Rounded down to ₹50, so the demo shows amounts people really hand over. */
const toFifty = (paise: number) => Math.floor(paise / 5000) * 5000;

/**
 * How the demo bills were paid. Every 12th UPI bill was split with cash.
 * `owing`: clients who left part of their last bill for later.
 */
export async function seedPayments(db: DB, orgId: string, visitRows: readonly VisitRow[], owing: readonly string[], goldId: string) {
  const lastBill = new Map(visitRows.map((v) => [v.customerId, v.id]));
  const dues: (typeof t.duesLedger.$inferInsert)[] = [];
  const rows: (typeof t.payments.$inferInsert)[] = [];
  visitRows.forEach((v, i) => {
    const at = v.createdAt as Date;
    const add = (method: VisitRow["paymentMethod"], amount: number) =>
      rows.push({ id: newId(), orgId, customerId: v.customerId, kind: "bill", method, amount, visitId: v.id, membershipId: method === "wallet" ? goldId : null, receivedAt: at, createdAt: at });
    const half = toFifty(v.total / 2);
    if (owing.includes(v.customerId) && lastBill.get(v.customerId) === v.id && half > 0) {
      dues.push({ id: newId(), orgId, customerId: v.customerId, visitId: v.id, amount: half, reason: "bill", createdAt: at });
      add(v.paymentMethod, v.total - half);
    } else if (v.paymentMethod === "upi" && i % 12 === 0 && half > 0) {
      add("cash", half);
      add("upi", v.total - half);
    } else {
      add(v.paymentMethod, v.total);
    }
  });
  for (let i = 0; i < rows.length; i += 200) await db.insert(t.payments).values(rows.slice(i, i + 200));
  if (dues.length > 0) await db.insert(t.duesLedger).values(dues);
}

import { DAY_MS, istDate, istDateTime, MINUTE_MS, startOfDayIST } from "@/domain";
import type { DB } from "./client";
import * as t from "./schema";
import { checkout, previewCheckout, type CheckoutInput } from "../store/checkout";
import { closeDay, openDay } from "../store/day-close";
import { addMoneyOut } from "../store/expenses";
import type { Actor } from "../store/guard";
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

const CLOSED_DAYS = 6;
/** 21:05, just after the demo salon shuts. */
const CLOSE_MINUTE = 1265;
const FLOAT_PAISE = 50_000;

/** The last days, closed each night by reception through the real code: tea every day, one purchase, one advance and one night with ₹150 missing. */
export async function seedClosedDays(db: DB, orgId: string, nowMs: number, desk: Actor, advanceTo: string) {
  const today = startOfDayIST(nowMs);
  for (let ago = CLOSED_DAYS; ago >= 1; ago--) {
    const date = istDate(today - ago * DAY_MS);
    const at = (minute: number) => new Date(istDateTime(date, minute));
    await addMoneyOut(db, orgId, { kind: "expense", type: "tea", amountPaise: 12_000, method: "cash", note: "Tea for the team" }, at(990), desk);
    if (ago === 4) await addMoneyOut(db, orgId, { kind: "expense", type: "supplies", amountPaise: 85_000, method: "upi", note: "Blades and neck strips" }, at(1000), desk);
    if (ago === 2) await addMoneyOut(db, orgId, { kind: "advance", stylistId: advanceTo, amountPaise: 100_000, method: "upi", note: "Asked for it on Monday" }, at(1010), desk);
    const day = await openDay(db, orgId, at(CLOSE_MINUTE), desk);
    const expectedPaise = (day.openingFloat ?? FLOAT_PAISE) + day.cashChange;
    const countedPaise = ago === 3 ? expectedPaise - 15_000 : expectedPaise;
    const note = ago === 3 ? "Gave ₹150 too much change in the evening rush" : "";
    await closeDay(db, orgId, { from: day.from, openingFloat: FLOAT_PAISE, expectedPaise, countedPaise, leftPaise: Math.min(FLOAT_PAISE, countedPaise), note }, at(CLOSE_MINUTE), desk);
  }
}

export interface DemoBill {
  customerId: string;
  stylistId: string;
  serviceId: string;
  minutesAgo: number;
  /** How it was paid, once the total is known. */
  pay: (total: number) => Partial<CheckoutInput>;
}

/** The bills since last night, saved through the real checkout. */
export async function seedOpenBills(db: DB, orgId: string, nowMs: number, desk: Actor, bills: readonly DemoBill[]) {
  for (const b of bills) {
    const at = new Date(nowMs - b.minutesAgo * MINUTE_MS);
    const input: CheckoutInput = { customerId: b.customerId, stylistId: b.stylistId, serviceIds: [b.serviceId], method: "cash" };
    const { bill } = await previewCheckout(db, orgId, input, at, desk);
    await checkout(db, orgId, { ...input, ...b.pay(bill.total) }, at, desk);
  }
}

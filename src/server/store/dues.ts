import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { duesBalance, formatINR, hasPhone, openDues, type PaymentMethod } from "@/domain";
import type { Conn, DB, Tx } from "../db/client";
import { customers, duesLedger, payments, visits } from "../db/schema";
import { notFound, StoreError } from "./errors";
import { bookingTime, cleanReason, DESK, lockOrg, once, requireOwner, type Actor } from "./guard";
import { newId } from "./ids";
import { addPayments } from "./payments";

/** What each client owes now. Below zero: the shop owes the client. */
export async function duesFor(conn: Conn, orgId: string, customerIds: string[]): Promise<Map<string, number>> {
  if (customerIds.length === 0) return new Map();
  const rows = await conn
    .select({ customerId: duesLedger.customerId, owes: sql<number>`sum(${duesLedger.amount})::float8` })
    .from(duesLedger)
    .where(and(eq(duesLedger.orgId, orgId), inArray(duesLedger.customerId, customerIds)))
    .groupBy(duesLedger.customerId);
  return new Map(rows.map((r) => [r.customerId, r.owes]));
}

type NewDue = Pick<typeof duesLedger.$inferInsert, "orgId" | "customerId" | "amount" | "reason" | "visitId" | "paymentId" | "note">;

export async function addDue(tx: Tx, due: NewDue, now: Date, actor: Actor) {
  await tx.insert(duesLedger).values({ id: newId(), ...due, createdBy: actor.userId, createdAt: now });
}

/** Put part of a bill on the client's dues. Only a client with a phone, and only up to the shop's limit unless the owner agrees. */
export async function addBillDue(
  tx: Tx,
  org: { id: string; duesLimitPaise: number },
  customer: { id: string; phone: string },
  due: { visitId: string; amountPaise: number; allowOverLimit?: boolean },
  now: Date,
  actor: Actor,
) {
  if (!hasPhone(customer.phone)) throw new StoreError("This client has no phone number, so the money cannot go on dues. Take it now");
  const owes = (await duesFor(tx, org.id, [customer.id])).get(customer.id) ?? 0;
  const after = owes + due.amountPaise;
  if (after > org.duesLimitPaise) {
    const text = `This client would owe ${formatINR(after)}. Your limit is ${formatINR(org.duesLimitPaise)}`;
    if (actor.role !== "owner") throw new StoreError(`${text}. Ask the owner`, 403);
    if (!due.allowOverLimit) throw new StoreError(`${text}. Allow more than the limit, or take more money now`, 409);
  }
  await addDue(tx, { orgId: org.id, customerId: customer.id, visitId: due.visitId, amount: due.amountPaise, reason: "bill" }, now, actor);
}

/** The client's open dues, oldest first, and the payments that can still be corrected. */
export async function duesDetail(conn: Conn, orgId: string, customerId: string) {
  const [rows, paid] = await Promise.all([
    conn
      .select({ d: duesLedger, billNo: visits.billNo })
      .from(duesLedger)
      .leftJoin(visits, eq(visits.id, duesLedger.visitId))
      .where(and(eq(duesLedger.orgId, orgId), eq(duesLedger.customerId, customerId)))
      .orderBy(asc(duesLedger.createdAt)),
    conn
      .select()
      .from(payments)
      .where(and(eq(payments.orgId, orgId), eq(payments.customerId, customerId), eq(payments.kind, "due"), isNull(payments.voidedAt)))
      .orderBy(desc(payments.createdAt)),
  ]);
  const billNo = new Map(rows.map((r) => [r.d.id, r.billNo]));
  const open = openDues(rows.map(({ d }) => ({ id: d.id, amount: d.amount, reason: d.reason, visitId: d.visitId, at: d.createdAt.getTime() })));
  return {
    owes: duesBalance(rows.map((r) => r.d)),
    open: open.map((d) => ({ id: d.id, at: d.at, billNo: billNo.get(d.id) ?? null, amount: d.amount, left: d.left })),
    payments: paid.map((p) => ({ id: p.id, at: p.createdAt.getTime(), amount: p.amount, method: p.method })),
  };
}

async function clientOf(tx: Tx, orgId: string, customerId: string) {
  const [customer] = await tx.select().from(customers).where(and(eq(customers.orgId, orgId), eq(customers.id, customerId)));
  if (!customer) throw notFound("Client");
  return { customer, owes: (await duesFor(tx, orgId, [customer.id])).get(customer.id) ?? 0 };
}

export interface DuePaymentInput {
  amountPaise: number;
  method: Exclude<PaymentMethod, "wallet">;
  upiRefLast4?: string;
  /** UPI only: the amount staff saw arrive. */
  receivedPaise?: number;
  requestKey?: string;
}

/** The client pays old dues. The oldest due is cleared first. */
export async function payDues(db: DB, orgId: string, customerId: string, input: DuePaymentInput, clock = new Date(), actor: Actor = DESK) {
  return db.transaction(async (tx) => {
    const now = bookingTime(await lockOrg(tx, orgId), clock);
    return once(tx, orgId, input.requestKey, async () => {
      const { customer, owes } = await clientOf(tx, orgId, customerId);
      if (owes <= 0) throw new StoreError("This client owes nothing", 409);
      if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0) throw new StoreError("Type how much the client paid");
      if (input.amountPaise > owes) throw new StoreError(`This client owes only ${formatINR(owes)}`, 409);
      if (input.method === "upi" && input.receivedPaise !== input.amountPaise) throw new StoreError("Show the UPI QR first, then tap Received", 409);
      const [paymentId] = await addPayments(tx, { orgId, customerId: customer.id, kind: "due", parts: [{ method: input.method, amountPaise: input.amountPaise, upiRefLast4: input.upiRefLast4 }] }, now, actor);
      await addDue(tx, { orgId, customerId: customer.id, paymentId, amount: -input.amountPaise, reason: "payment" }, now, actor);
      return { paymentId, owes: owes - input.amountPaise };
    });
  });
}

/** The owner gives up on a due. No money moves. */
export async function writeOffDues(db: DB, orgId: string, customerId: string, input: { amountPaise: number; reason: string; requestKey?: string }, clock = new Date(), actor: Actor = DESK) {
  requireOwner(actor);
  const note = cleanReason(input.reason);
  return db.transaction(async (tx) => {
    const now = bookingTime(await lockOrg(tx, orgId), clock);
    return once(tx, orgId, input.requestKey, async () => {
      const { customer, owes } = await clientOf(tx, orgId, customerId);
      if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0 || input.amountPaise > owes) throw new StoreError(`Type an amount up to ${formatINR(Math.max(0, owes))}`, 409);
      await addDue(tx, { orgId, customerId: customer.id, amount: -input.amountPaise, reason: "write_off", note }, now, actor);
      return { owes: owes - input.amountPaise };
    });
  });
}

/** A cancelled bill can leave the shop owing the client. The owner hands that money back. */
export async function giveBackCredit(db: DB, orgId: string, customerId: string, input: { method: Exclude<PaymentMethod, "wallet">; requestKey?: string }, clock = new Date(), actor: Actor = DESK) {
  requireOwner(actor);
  return db.transaction(async (tx) => {
    const now = bookingTime(await lockOrg(tx, orgId), clock);
    return once(tx, orgId, input.requestKey, async () => {
      const { customer, owes } = await clientOf(tx, orgId, customerId);
      if (owes >= 0) throw new StoreError("The shop owes this client nothing", 409);
      const [paymentId] = await addPayments(tx, { orgId, customerId: customer.id, kind: "due", parts: [{ method: input.method, amountPaise: owes }] }, now, actor);
      await addDue(tx, { orgId, customerId: customer.id, paymentId, amount: -owes, reason: "payment", note: "Money given back" }, now, actor);
      return { paymentId, givenBackPaise: -owes, owes: 0 };
    });
  });
}

/**
 * A due payment, or money given back, that was typed by mistake. It stays in the book, marked as cancelled, and what the
 * client owes goes back to what it was.
 */
export async function cancelDuePayment(db: DB, orgId: string, paymentId: string, reason: string, clock = new Date(), actor: Actor = DESK) {
  requireOwner(actor);
  const note = cleanReason(reason);
  return db.transaction(async (tx) => {
    const now = bookingTime(await lockOrg(tx, orgId), clock);
    const [p] = await tx
      .select()
      .from(payments)
      .where(and(eq(payments.orgId, orgId), eq(payments.id, paymentId), eq(payments.kind, "due")));
    if (!p) throw notFound("Payment");
    if (p.voidedAt) throw new StoreError("This payment is already cancelled", 409);
    await tx.update(payments).set({ voidedAt: now }).where(and(eq(payments.orgId, orgId), eq(payments.id, p.id)));
    await addDue(tx, { orgId, customerId: p.customerId, paymentId: p.id, amount: p.amount, reason: "void", note }, now, actor);
    return { ok: true };
  });
}

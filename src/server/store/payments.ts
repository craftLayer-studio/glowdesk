import { and, asc, eq, inArray } from "drizzle-orm";
import { singlePayment, type PaymentMethod, type PaymentPart } from "@/domain";
import type { Conn, Tx } from "../db/client";
import { duesLedger, payments, type visits } from "../db/schema";
import type { Actor } from "./guard";
import { newId } from "./ids";

type Visit = Pick<typeof visits.$inferSelect, "id" | "total" | "paymentMethod">;
type NewPayments = {
  orgId: string;
  customerId: string;
  kind: "bill" | "plan_sale" | "due";
  parts: readonly PaymentPart[];
  visitId?: string;
  customerPackageId?: string;
  /** The membership that was sold, or whose wallet pays. */
  membershipId?: string | null;
  /** UPI parts are saved as "not confirmed yet". */
  awaitUpi?: boolean;
};

/** Save the money for one action. Returns the new payment ids in the order of `parts`. */
export async function addPayments(tx: Tx, p: NewPayments, now: Date, actor: Actor): Promise<string[]> {
  const rows = p.parts.map((part) => {
    const isPending = p.awaitUpi === true && part.method === "upi";
    return {
      id: newId(),
      orgId: p.orgId,
      customerId: p.customerId,
      kind: p.kind,
      method: part.method,
      amount: part.amountPaise,
      visitId: p.visitId ?? null,
      customerPackageId: p.customerPackageId ?? null,
      membershipId: p.kind === "plan_sale" || part.method === "wallet" ? p.membershipId ?? null : null,
      upiRefLast4: part.upiRefLast4 ?? "",
      receivedBy: isPending ? null : actor.userId,
      receivedAt: isPending ? null : now,
      createdAt: now,
    };
  });
  if (rows.length > 0) await tx.insert(payments).values(rows);
  return rows.map((r) => r.id);
}

export interface VisitMoney {
  parts: PaymentPart[];
  /** UPI money that nobody has confirmed yet. */
  pendingUpiPaise: number;
  /** What went on the client's dues when the bill was saved. */
  duePaise: number;
}

/**
 * How each bill was paid. Bills saved before the `payments` table have no rows there:
 * their whole total was taken by `visits.payment_method`.
 */
export async function moneyOfVisits(conn: Conn, orgId: string, rows: readonly Visit[]): Promise<Map<string, VisitMoney>> {
  const out = new Map<string, VisitMoney>();
  if (rows.length === 0) return out;
  const ids = rows.map((r) => r.id);
  const [paid, dues] = await Promise.all([
    conn.select().from(payments).where(and(eq(payments.orgId, orgId), inArray(payments.visitId, ids))).orderBy(asc(payments.createdAt)),
    conn.select().from(duesLedger).where(and(eq(duesLedger.orgId, orgId), inArray(duesLedger.visitId, ids), eq(duesLedger.reason, "bill"))),
  ]);
  for (const v of rows) {
    const saved = paid.filter((p) => p.visitId === v.id);
    const mine = saved.filter((p) => p.voidedAt === null);
    const duePaise = dues.filter((d) => d.visitId === v.id).reduce((s, d) => s + d.amount, 0);
    const parts = mine.map((p) => ({ method: p.method as PaymentMethod, amountPaise: p.amount, upiRefLast4: p.upiRefLast4 || undefined }));
    out.set(v.id, {
      parts: saved.length === 0 && duePaise === 0 ? singlePayment(v.paymentMethod, v.total) : parts,
      pendingUpiPaise: mine.filter((p) => p.receivedAt === null).reduce((s, p) => s + p.amount, 0),
      duePaise,
    });
  }
  return out;
}

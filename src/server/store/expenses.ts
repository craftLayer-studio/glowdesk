import { and, desc, eq, gt, inArray, sql } from "drizzle-orm";
import { formatINR, type ExpenseType, type MoneyOut, type MoneyOutKind } from "@/domain";
import type { Conn, DB } from "../db/client";
import { expenses, stylists, users, visits } from "../db/schema";
import { notFound, StoreError } from "./errors";
import { bookingTime, cleanReason, DESK, lockOrg, once, type Actor } from "./guard";
import { newId } from "./ids";

/** ₹10,00,000. A bigger number is a typing mistake. */
export const MAX_EXPENSE_PAISE = 100_000_000;

export interface MoneyOutInput {
  kind: MoneyOutKind;
  /** Only for a shop expense. */
  type?: ExpenseType;
  amountPaise: number;
  method: MoneyOut["method"];
  note: string;
  /** Who got it: for an advance, pay or a tip. */
  stylistId?: string;
  requestKey?: string;
}

/** Tips that came to the shop by UPI or card and nobody has handed to the barber yet. A cash tip never comes to the shop. */
export async function tipsToHandOver(conn: Conn, orgId: string): Promise<{ stylistId: string; name: string; amountPaise: number }[]> {
  const [got, given, team] = await Promise.all([
    conn
      .select({ stylistId: visits.tipStylistId, amount: sql<number>`sum(${visits.tip})::float8` })
      .from(visits)
      .where(and(eq(visits.orgId, orgId), eq(visits.status, "paid"), gt(visits.tip, 0), inArray(visits.tipMethod, ["upi", "card"])))
      .groupBy(visits.tipStylistId),
    conn
      .select({ stylistId: expenses.stylistId, amount: sql<number>`sum(${expenses.amount})::float8` })
      .from(expenses)
      .where(and(eq(expenses.orgId, orgId), eq(expenses.kind, "tip")))
      .groupBy(expenses.stylistId),
    conn.select({ id: stylists.id, name: stylists.name }).from(stylists).where(eq(stylists.orgId, orgId)),
  ]);
  return team
    .map((s) => ({ stylistId: s.id, name: s.name, amountPaise: (got.find((g) => g.stylistId === s.id)?.amount ?? 0) - (given.find((g) => g.stylistId === s.id)?.amount ?? 0) }))
    .filter((t) => t.amountPaise > 0);
}

/** Write down money that leaves the shop, so that the drawer can be checked tonight. */
export async function addMoneyOut(db: DB, orgId: string, input: MoneyOutInput, clock = new Date(), actor: Actor = DESK) {
  if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0 || input.amountPaise > MAX_EXPENSE_PAISE) throw new StoreError(`Type an amount from ₹1 to ${formatINR(MAX_EXPENSE_PAISE)}`);
  const isExpense = input.kind === "expense";
  if (isExpense && !input.type) throw new StoreError("Choose what the money was for");
  if (isExpense && input.note.trim().length < 3) throw new StoreError("Write a short note: what did you buy?");
  if (!isExpense && !input.stylistId) throw new StoreError("Choose who got the money");
  return db.transaction(async (tx) => {
    const now = bookingTime(await lockOrg(tx, orgId), clock);
    return once(tx, orgId, input.requestKey, async () => {
      if (!isExpense) {
        const [s] = await tx.select({ id: stylists.id }).from(stylists).where(and(eq(stylists.orgId, orgId), eq(stylists.id, input.stylistId!)));
        if (!s) throw notFound("Stylist");
      }
      if (input.kind === "tip") {
        const open = (await tipsToHandOver(tx, orgId)).find((t) => t.stylistId === input.stylistId)?.amountPaise ?? 0;
        if (input.amountPaise > open) throw new StoreError(open === 0 ? "No tip is waiting for this person" : `Only ${formatINR(open)} of tips is waiting for this person`, 409);
      }
      const id = newId();
      await tx.insert(expenses).values({
        id,
        orgId,
        kind: input.kind,
        type: isExpense ? input.type : null,
        amount: input.amountPaise,
        method: input.method,
        note: input.note.trim(),
        stylistId: isExpense ? null : input.stylistId,
        createdBy: actor.userId,
        createdAt: now,
      });
      return { id };
    });
  });
}

/**
 * Take back an entry typed by mistake: a second row with the opposite amount. The owner can do this for any entry,
 * staff only for their own ones since the last day close.
 */
export async function cancelMoneyOut(db: DB, orgId: string, id: string, reasonInput: string, clock = new Date(), actor: Actor = DESK) {
  const reason = cleanReason(reasonInput);
  return db.transaction(async (tx) => {
    const org = await lockOrg(tx, orgId);
    const now = bookingTime(org, clock);
    const [e] = await tx.select().from(expenses).where(and(eq(expenses.orgId, orgId), eq(expenses.id, id), gt(expenses.amount, 0)));
    if (!e) throw notFound("Entry");
    const isOwnOpenEntry = actor.userId !== null && e.createdBy === actor.userId && (org.booksClosedAt === null || e.createdAt > org.booksClosedAt);
    if (actor.role !== "owner" && !isOwnOpenEntry) throw new StoreError("Only the owner can correct this entry", 403);
    const [done] = await tx.select({ id: expenses.id }).from(expenses).where(and(eq(expenses.orgId, orgId), eq(expenses.reversesId, e.id)));
    if (done) throw new StoreError("This entry is already corrected", 409);
    const { kind, type, method, stylistId } = e;
    await tx.insert(expenses).values({ id: newId(), orgId, kind, type, method, stylistId, amount: -e.amount, note: reason, reversesId: e.id, createdBy: actor.userId, createdAt: now });
    return { ok: true };
  });
}

/** Money out after `from`, newest first, with who wrote it. */
export async function moneyOutSince(conn: Conn, orgId: string, from: Date) {
  const rows = await conn
    .select({ e: expenses, stylistName: stylists.name, byName: users.name })
    .from(expenses)
    .leftJoin(stylists, eq(stylists.id, expenses.stylistId))
    .leftJoin(users, eq(users.id, expenses.createdBy))
    .where(and(eq(expenses.orgId, orgId), gt(expenses.createdAt, from)))
    .orderBy(desc(expenses.createdAt));
  const corrected = new Set(rows.map((r) => r.e.reversesId));
  return rows.map(({ e, stylistName, byName }) => ({
    id: e.id,
    kind: e.kind,
    type: e.type,
    amount: e.amount,
    method: e.method,
    note: e.note,
    stylistName,
    byName,
    createdBy: e.createdBy,
    at: e.createdAt.getTime(),
    isCorrected: corrected.has(e.id),
  }));
}

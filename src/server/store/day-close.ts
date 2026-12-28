import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, notExists, or, sql, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import {
  byMethod,
  cashBook,
  closeText,
  DIFFERENCE_NEEDS_NOTE_PAISE,
  differenceText,
  expectedCash,
  formatINR,
  formatMinuteOfDay,
  istDate,
  istMinuteOfDay,
  needsNote,
  revenueByStylist,
  shareVisit,
  startOfDayIST,
  toCsv,
  waMeLink,
  type DayTotals,
  type MoneyIn,
  type PaymentMethod,
} from "@/domain";
import type { Conn, DB } from "../db/client";
import { customerPackages, dayCloses, duesLedger, expenses, memberships, orgs, payments, stylists, users, visitLines, visits } from "../db/schema";
import { awaitingBills } from "./bills";
import { notFound, StoreError } from "./errors";
import { moneyOutSince, tipsToHandOver } from "./expenses";
import { bookingTime, cleanReason, DESK, lockOrg, once, requireOwner, type Actor } from "./guard";
import { newId } from "./ids";

/** A first close before 6 am still belongs to the evening before (estimate). */
const NIGHT_MS = 6 * 3_600_000;
const MAX_LISTED_CLOSES = 400;

type Close = typeof dayCloses.$inferSelect;

/** After `from`, up to and including `to`: two closes in a row never miss a payment and never count one twice. */
const within = (column: PgColumn | SQL, from: Date, to: Date) => and(sql`${column} > ${from.toISOString()}::timestamptz`, sql`${column} <= ${to.toISOString()}::timestamptz`)!;

async function lastClose(conn: Conn, orgId: string): Promise<Close | undefined> {
  const [row] = await conn.select().from(dayCloses).where(and(eq(dayCloses.orgId, orgId), isNull(dayCloses.reopenedAt))).orderBy(desc(dayCloses.periodEnd)).limit(1);
  return row;
}

/** Where the open day starts: at the last close. Without one, where a close that was opened again started, or this morning. */
async function periodStart(conn: Conn, orgId: string, last: Close | undefined, now: Date): Promise<Date> {
  if (last) return last.periodEnd;
  const [reopened] = await conn.select({ from: dayCloses.periodStart }).from(dayCloses).where(eq(dayCloses.orgId, orgId)).orderBy(asc(dayCloses.periodStart)).limit(1);
  return reopened?.from ?? new Date(startOfDayIST(now.getTime() - NIGHT_MS));
}

/** Money received and given back in the period. A payment that was cancelled later counts twice: in when it came, out when it was cancelled. */
async function moneyIn(conn: Conn, orgId: string, from: Date, to: Date): Promise<MoneyIn[]> {
  const saved = await conn
    .select()
    .from(payments)
    .where(and(eq(payments.orgId, orgId), isNotNull(payments.receivedAt), or(within(payments.receivedAt, from, to), within(payments.voidedAt, from, to))));
  const isIn = (at: Date | null) => at !== null && at > from && at <= to;
  const rows = saved.flatMap((p) => [
    ...(isIn(p.receivedAt) ? [{ kind: p.kind, method: p.method, amount: p.amount }] : []),
    ...(isIn(p.voidedAt) ? [{ kind: p.kind, method: p.method, amount: -p.amount }] : []),
  ]);
  return [...rows, ...(await oldMoneyIn(conn, orgId, from, to))];
}

/** Bills and plan sales from before the `payments` table have no rows there. The first close after the change can still meet some. */
async function oldMoneyIn(conn: Conn, orgId: string, from: Date, to: Date): Promise<MoneyIn[]> {
  const unpaid = (link: PgColumn, id: PgColumn) => notExists(conn.select({ one: sql`1` }).from(payments).where(and(eq(payments.orgId, orgId), eq(link, id))));
  const noDue = notExists(conn.select({ one: sql`1` }).from(duesLedger).where(and(eq(duesLedger.orgId, orgId), eq(duesLedger.visitId, visits.id))));
  const [bills, packs, plans] = await Promise.all([
    conn
      .select({ method: visits.paymentMethod, amount: visits.total })
      .from(visits)
      .where(and(eq(visits.orgId, orgId), eq(visits.status, "paid"), gt(visits.total, 0), within(visits.createdAt, from, to), unpaid(payments.visitId, visits.id), noDue)),
    conn
      .select({ method: customerPackages.paymentMethod, amount: customerPackages.pricePaise })
      .from(customerPackages)
      .where(and(eq(customerPackages.orgId, orgId), isNull(customerPackages.voidedAt), isNull(customerPackages.importBatchId), gt(customerPackages.pricePaise, 0), within(customerPackages.createdAt, from, to), unpaid(payments.customerPackageId, customerPackages.id))),
    conn
      .select({ method: memberships.paymentMethod, amount: memberships.pricePaise })
      .from(memberships)
      .where(and(eq(memberships.orgId, orgId), isNull(memberships.voidedAt), gt(memberships.pricePaise, 0), within(memberships.createdAt, from, to), unpaid(payments.membershipId, memberships.id))),
  ]);
  return [
    ...bills.map((b) => ({ kind: "bill" as const, ...b })),
    ...[...packs, ...plans].map((p) => ({ kind: "plan_sale" as const, method: p.method as PaymentMethod, amount: p.amount })),
  ];
}

/** Bills paid in the period, with the share of each barber. */
async function paidBills(conn: Conn, orgId: string, from: Date, to: Date) {
  const paidAt = sql`coalesce(${visits.paidAt}, ${visits.createdAt})`;
  const [rows, team] = await Promise.all([
    conn.select().from(visits).where(and(eq(visits.orgId, orgId), eq(visits.status, "paid"), within(paidAt, from, to))),
    conn.select({ id: stylists.id, name: stylists.name }).from(stylists).where(eq(stylists.orgId, orgId)),
  ]);
  const helpers = rows.length === 0 ? [] : await conn
    .select()
    .from(visitLines)
    .where(and(eq(visitLines.orgId, orgId), isNotNull(visitLines.stylistId), inArray(visitLines.visitId, rows.map((r) => r.id))));
  const shares = rows.flatMap((v) =>
    shareVisit(
      { customerId: v.customerId, stylistId: v.stylistId, total: v.total, taxable: v.taxable, commission: v.commission, serviceMinutes: v.serviceMinutes, at: v.createdAt.getTime() },
      helpers.filter((h) => h.visitId === v.id).map((h) => ({ stylistId: h.stylistId!, net: h.net, commission: h.commission })),
    ),
  );
  return {
    bills: { count: rows.length, totalPaise: rows.reduce((s, v) => s + v.total, 0) },
    discountPaise: rows.reduce((s, v) => s + v.manualDiscount, 0),
    barbers: revenueByStylist(shares).map((r) => ({ stylistId: r.stylistId, name: team.find((t) => t.id === r.stylistId)?.name ?? "", bills: r.visits, totalPaise: r.revenue })),
  };
}

/** Tips by UPI or card. One that came with a bill that was cancelled later goes back with it. */
async function tipsIn(conn: Conn, orgId: string, from: Date, to: Date): Promise<DayTotals["tips"]> {
  const rows = await conn
    .select({ tip: visits.tip, method: visits.tipMethod, paidAt: visits.paidAt, voidedAt: visits.voidedAt })
    .from(visits)
    .where(and(eq(visits.orgId, orgId), gt(visits.tip, 0), isNotNull(visits.paidAt), or(within(visits.paidAt, from, to), within(visits.voidedAt, from, to))));
  const isIn = (at: Date | null) => at !== null && at > from && at <= to;
  const net = (method: "upi" | "card") => rows.filter((r) => r.method === method).reduce((s, r) => s + (isIn(r.paidAt) ? r.tip : 0) - (isIn(r.voidedAt) ? r.tip : 0), 0);
  return { upi: net("upi"), card: net("card") };
}

async function duesIn(conn: Conn, orgId: string, from: Date, to: Date): Promise<DayTotals["dues"]> {
  const rows = await conn.select().from(duesLedger).where(and(eq(duesLedger.orgId, orgId), within(duesLedger.createdAt, from, to)));
  const sum = (isWanted: (r: (typeof rows)[number]) => boolean) => rows.reduce((s, r) => s + (isWanted(r) ? r.amount : 0), 0);
  // A "void" row takes back the due of a bill (minus), a due payment (plus), or money given back (minus, with the payment).
  return {
    given: sum((r) => r.reason === "bill" || (r.reason === "void" && r.visitId !== null)),
    collected: 0 - sum((r) => (r.reason === "payment" && r.amount < 0) || (r.reason === "void" && r.amount > 0)),
    writtenOff: 0 - sum((r) => r.reason === "write_off"),
  };
}

async function totalsOf(conn: Conn, orgId: string, from: Date, to: Date): Promise<DayTotals> {
  const [ins, outs, paid, cancelled, tips, dues, waiting] = await Promise.all([
    moneyIn(conn, orgId, from, to),
    conn.select().from(expenses).where(and(eq(expenses.orgId, orgId), within(expenses.createdAt, from, to))),
    paidBills(conn, orgId, from, to),
    conn.select({ total: visits.total }).from(visits).where(and(eq(visits.orgId, orgId), eq(visits.status, "void"), within(visits.voidedAt, from, to))),
    tipsIn(conn, orgId, from, to),
    duesIn(conn, orgId, from, to),
    awaitingBills(conn, orgId),
  ]);
  return {
    cash: cashBook(ins, outs),
    ...byMethod(ins),
    tips,
    ...paid,
    cancelled: { count: cancelled.length, totalPaise: cancelled.reduce((s, v) => s + v.total, 0) },
    dues,
    waiting: { count: waiting.length, totalPaise: waiting.reduce((s, w) => s + w.upiPaise, 0) },
  };
}

/** The open day: what came in and went out since the last close, and what must be in the drawer. */
export async function openDay(db: DB, orgId: string, now = new Date(), actor: Actor = DESK) {
  const last = await lastClose(db, orgId);
  const from = await periodStart(db, orgId, last, now);
  const [totals, moneyOut, tips] = await Promise.all([totalsOf(db, orgId, from, now), moneyOutSince(db, orgId, from), tipsToHandOver(db, orgId)]);
  return {
    from: from.getTime(),
    /** Null: the first close. Somebody has to type what was in the drawer this morning. */
    openingFloat: last?.leftInDrawer ?? null,
    /** Expected cash without the opening float. */
    cashChange: expectedCash(0, totals.cash),
    totals,
    moneyOut: moneyOut.map(({ createdBy, ...m }) => ({ ...m, canCorrect: m.amount > 0 && !m.isCorrected && (actor.role === "owner" || createdBy === actor.userId) })),
    tipsToHandOver: tips,
  };
}

export interface CloseInput {
  /** `from` of the open day on the screen. */
  from: number;
  /** Only for the first close. */
  openingFloat?: number;
  /** What the screen said must be in the drawer. Never used as the figure, only checked. */
  expectedPaise: number;
  countedPaise: number;
  /** Stays in the drawer for tomorrow. */
  leftPaise: number;
  note: string;
  requestKey?: string;
}

function checkCount(input: CloseInput, expected: number) {
  if (!Number.isInteger(input.countedPaise) || input.countedPaise < 0) throw new StoreError("Count the cash and type the amount");
  if (!Number.isInteger(input.leftPaise) || input.leftPaise < 0 || input.leftPaise > input.countedPaise) throw new StoreError(`You counted ${formatINR(input.countedPaise)}. You cannot leave more than that in the drawer`);
  if (input.expectedPaise !== expected) throw new StoreError(`Not closed: somebody saved money just now. ${formatINR(expected)} must be in the drawer. Check the count and tap again`, 409);
  const difference = input.countedPaise - expected;
  if (needsNote(difference) && input.note.trim().length < 3) throw new StoreError(`${differenceText(difference)}. Write why, because it is more than ${formatINR(DIFFERENCE_NEEDS_NOTE_PAISE)}`);
  return difference;
}

/** Close the day: count the drawer, keep the difference, and lock everything up to now. */
export async function closeDay(db: DB, orgId: string, input: CloseInput, clock = new Date(), actor: Actor = DESK) {
  return db.transaction(async (tx) => {
    const org = await lockOrg(tx, orgId);
    const now = bookingTime(org, clock);
    return once(tx, orgId, input.requestKey, async () => {
      const last = await lastClose(tx, orgId);
      const from = await periodStart(tx, orgId, last, now);
      if (from.getTime() !== input.from) throw new StoreError("Somebody already closed the day. Reload this page", 409);
      const openingFloat = last?.leftInDrawer ?? input.openingFloat;
      if (openingFloat === undefined || !Number.isInteger(openingFloat) || openingFloat < 0) throw new StoreError("Type how much cash was in the drawer this morning");
      const totals = await totalsOf(tx, orgId, from, now);
      const expected = expectedCash(openingFloat, totals.cash);
      const difference = checkCount(input, expected);
      const id = newId();
      await tx.insert(dayCloses).values({
        id,
        orgId,
        periodStart: from,
        periodEnd: now,
        openingFloat,
        expectedCash: expected,
        countedCash: input.countedPaise,
        difference,
        leftInDrawer: input.leftPaise,
        totals,
        note: input.note.trim(),
        closedBy: actor.userId,
        createdAt: now,
      });
      await tx.update(orgs).set({ booksClosedAt: now }).where(eq(orgs.id, orgId));
      return { id, expected, counted: input.countedPaise, difference, takenOut: input.countedPaise - input.leftPaise };
    });
  });
}

/** Open the latest close again. It stays in the list, marked; the next close covers its time too. Older ones stay locked. */
export async function reopenDay(db: DB, orgId: string, closeId: string, reasonInput: string, clock = new Date(), actor: Actor = DESK) {
  requireOwner(actor);
  const reopenReason = cleanReason(reasonInput);
  return db.transaction(async (tx) => {
    await lockOrg(tx, orgId);
    const [close] = await tx.select().from(dayCloses).where(and(eq(dayCloses.orgId, orgId), eq(dayCloses.id, closeId)));
    if (!close) throw notFound("Day close");
    if (close.reopenedAt) throw new StoreError("This day is already open again", 409);
    if ((await lastClose(tx, orgId))?.id !== close.id) throw new StoreError("Only the latest day close can be opened again. Older ones stay locked", 409);
    await tx.update(dayCloses).set({ reopenedAt: clock, reopenedBy: actor.userId, reopenReason }).where(and(eq(dayCloses.orgId, orgId), eq(dayCloses.id, close.id)));
    const before = await lastClose(tx, orgId);
    await tx.update(orgs).set({ booksClosedAt: before?.periodEnd ?? null }).where(eq(orgs.id, orgId));
    return { ok: true };
  });
}

/** Past closes, newest first, with a ready WhatsApp text for the owner. */
export async function pastCloses(db: DB, orgId: string, limit = MAX_LISTED_CLOSES) {
  const [[org], [owner], rows] = await Promise.all([
    db.select().from(orgs).where(eq(orgs.id, orgId)),
    db.select({ phone: users.phone }).from(users).where(and(eq(users.orgId, orgId), eq(users.role, "owner"))).orderBy(users.createdAt).limit(1),
    db
      .select({ c: dayCloses, closedByName: users.name })
      .from(dayCloses)
      .leftJoin(users, eq(users.id, dayCloses.closedBy))
      .where(eq(dayCloses.orgId, orgId))
      .orderBy(desc(dayCloses.periodEnd), desc(dayCloses.createdAt))
      .limit(limit),
  ]);
  const latestId = rows.find((r) => r.c.reopenedAt === null)?.c.id;
  return rows.map(({ c, closedByName }) => ({
    id: c.id,
    from: c.periodStart.getTime(),
    at: c.periodEnd.getTime(),
    openingFloat: c.openingFloat,
    expected: c.expectedCash,
    counted: c.countedCash,
    difference: c.difference,
    left: c.leftInDrawer,
    totals: c.totals,
    note: c.note,
    closedByName,
    reopenedAt: c.reopenedAt?.getTime() ?? null,
    reopenReason: c.reopenReason,
    isLatest: c.id === latestId,
    shareLink: owner && c.reopenedAt === null ? waMeLink(owner.phone, closeText({ shopName: org.name, at: c.periodEnd.getTime(), expected: c.expectedCash, counted: c.countedCash, note: c.note, totals: c.totals })) : null,
  }));
}

/** The same list as a CSV file. Amounts are plain rupees, so a sheet can add them up. */
export async function closesCsv(db: DB, orgId: string): Promise<string> {
  const rupees = (paise: number) => paise / 100;
  const header = ["Closed at", "From", "Closed by", "Opening cash", "Cash bills", "Cash packages", "Cash dues", "Cash given back", "Cash expenses", "Cash to staff", "Cash tips paid", "Expected cash", "Counted cash", "Difference", "Left in drawer", "UPI", "UPI tips", "Card", "Wallet", "Bills", "Bills total", "Cancelled bills", "Cancelled total", "Discounts", "Dues given", "Dues collected", "Note", "Opened again"];
  const when = (at: number) => `${istDate(at)} ${formatMinuteOfDay(istMinuteOfDay(at))}`;
  const rows = (await pastCloses(db, orgId)).map(({ totals: t, ...c }) => [
    when(c.at),
    when(c.from),
    c.closedByName ?? "",
    ...[c.openingFloat, t.cash.bills, t.cash.planSales, t.cash.dues, t.cash.givenBack, t.cash.expenses, t.cash.staff, t.cash.tips, c.expected, c.counted, c.difference, c.left, t.received.upi, t.tips.upi, t.received.card, t.received.wallet].map(rupees),
    t.bills.count,
    rupees(t.bills.totalPaise),
    t.cancelled.count,
    ...[t.cancelled.totalPaise, t.discountPaise, t.dues.given, t.dues.collected].map(rupees),
    c.note,
    c.reopenedAt ? `${when(c.reopenedAt)}: ${c.reopenReason}` : "",
  ]);
  return toCsv([header, ...rows]);
}

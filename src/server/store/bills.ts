import { and, asc, desc, eq, gt, gte, isNull, sql } from "drizzle-orm";
import { billHeading, canClaimRecovery, DAY_MS, duesBalance, formatINR, isRecovered, isValidGstin, normaliseGstin, RECOVERY_WINDOW_DAYS, tenderText, upiLink, writtenOffOf, type PaymentPart } from "@/domain";
import type { Conn, DB, Tx } from "../db/client";
import { customerPackages, customers, duesLedger, memberships, orgs, payments, rebookNudges, reviews, stylists, visitLines, visits } from "../db/schema";
import { messaging } from "../adapters/messaging";
import { appUrl } from "../config";
import { consentFor } from "./customers";
import { addBillDue, addDue } from "./dues";
import { notFound, StoreError } from "./errors";
import { bookingTime, cleanReason, DESK, lockOrg, once, requireOwner, type Actor } from "./guard";
import { newId } from "./ids";
import { addPayments, moneyOfVisits } from "./payments";

type Org = typeof orgs.$inferSelect;
type Visit = typeof visits.$inferSelect;

/** What the bill is called, and the GSTIN printed on it (null when the salon may not collect GST). */
export function billDocument(org: { gstin: string }) {
  return { heading: billHeading(org.gstin), gstin: isValidGstin(org.gstin) ? normaliseGstin(org.gstin) : null };
}

/** Recovered revenue: the latest unconverted nudge sent within the window. */
export async function creditNudge(tx: Tx, org: Org, visit: Pick<Visit, "id" | "customerId" | "total">, now: Date): Promise<number> {
  const windowStart = new Date(now.getTime() - RECOVERY_WINDOW_DAYS * DAY_MS);
  const [nudge] = await tx
    .select()
    .from(rebookNudges)
    .where(and(eq(rebookNudges.orgId, org.id), eq(rebookNudges.customerId, visit.customerId), isNull(rebookNudges.bookedVisitId), gte(rebookNudges.sentAt, windowStart)))
    .orderBy(desc(rebookNudges.sentAt))
    .limit(1);
  if (!nudge || !isRecovered(nudge.sentAt.getTime(), now.getTime())) return 0;
  const recovered = canClaimRecovery(org) ? visit.total : 0;
  await tx.update(rebookNudges).set({ bookedVisitId: visit.id, recoveredPaise: recovered }).where(and(eq(rebookNudges.orgId, org.id), eq(rebookNudges.id, nudge.id)));
  return recovered;
}

interface PaidBill {
  billNo: number;
  total: number;
  stylistName: string;
  reviewToken: string;
  parts: readonly PaymentPart[];
  duePaise: number;
}

/** The bill and the review link, for a client who allowed service updates. Written only once the bill is paid. */
export async function writeBillMessage(tx: Tx, org: Org, bill: PaidBill, customer: { id: string; name: string; phone: string }) {
  const consent = (await consentFor(tx, org.id, [customer.id])).get(customer.id)!;
  if (!consent.service_updates) return;
  await messaging().send(tx, {
    orgId: org.id,
    customerId: customer.id,
    channel: "whatsapp",
    purpose: "utility",
    template: "bill_and_review",
    toPhone: customer.phone,
    body: `Thank you for visiting ${org.name}, ${customer.name.split(" ")[0]}. ${billDocument(org).heading} #${bill.billNo}: ${formatINR(bill.total)}, ${tenderText(bill.parts, bill.duePaise)}. How was your visit with ${bill.stylistName}? Rate us: ${appUrl()}/r/${bill.reviewToken}`,
  });
}

async function visitForUpdate(tx: Tx, orgId: string, visitId: string) {
  const [row] = await tx
    .select({ v: visits, customer: customers, stylistName: stylists.name })
    .from(visits)
    .innerJoin(customers, eq(customers.id, visits.customerId))
    .innerJoin(stylists, eq(stylists.id, visits.stylistId))
    .where(and(eq(visits.orgId, orgId), eq(visits.id, visitId)));
  if (!row) throw notFound("Bill");
  return row;
}

/** What the client still has to pay by UPI: the unconfirmed payments, plus a UPI tip. */
const pendingUpi = (v: Pick<Visit, "tip" | "tipMethod">, unconfirmedPaise: number) => unconfirmedPaise + (v.tipMethod === "upi" ? v.tip : 0);

/** Bills whose UPI money nobody has confirmed yet, oldest first, for the desk screen. */
export async function awaitingBills(db: Conn, orgId: string) {
  const [[org], rows] = await Promise.all([
    db.select().from(orgs).where(eq(orgs.id, orgId)),
    db
      .select({ v: visits, customerName: customers.name })
      .from(visits)
      .innerJoin(customers, eq(customers.id, visits.customerId))
      .where(and(eq(visits.orgId, orgId), eq(visits.status, "awaiting_payment")))
      .orderBy(asc(visits.createdAt)),
  ]);
  const money = await moneyOfVisits(db, orgId, rows.map((r) => r.v));
  return rows.map(({ v, customerName }) => {
    const upiPaise = pendingUpi(v, money.get(v.id)!.pendingUpiPaise);
    return {
      id: v.id,
      billNo: v.billNo,
      customerName,
      total: v.total,
      upiPaise,
      /** The part of `upiPaise` that is for the barber. */
      tipPaise: v.tipMethod === "upi" ? v.tip : 0,
      at: v.createdAt.getTime(),
      upiLink: org.upiVpa !== "" ? upiLink({ vpa: org.upiVpa, payeeName: org.name, amount: upiPaise, note: `Bill ${v.billNo}` }) : null,
    };
  });
}

export interface SettleInput {
  /** `upi`: the money arrived. Anything else: the client paid this way instead. */
  how: "upi" | "cash" | "card" | "due";
  /** UPI only: the amount staff saw arrive, tip included. */
  receivedPaise?: number;
  upiRefLast4?: string;
  allowOverLimit?: boolean;
  requestKey?: string;
}

/** Close a bill that was waiting for UPI. Nothing closes it by itself. */
export async function settleAwaiting(db: DB, orgId: string, visitId: string, input: SettleInput, clock = new Date(), actor: Actor = DESK) {
  return db.transaction(async (tx) => {
    const org = await lockOrg(tx, orgId);
    const now = bookingTime(org, clock);
    return once(tx, orgId, input.requestKey, async () => {
      const { v, customer, stylistName } = await visitForUpdate(tx, orgId, visitId);
      if (v.status !== "awaiting_payment") throw new StoreError(v.status === "void" ? "This bill was cancelled" : "This bill is already paid", 409);
      const unconfirmed = and(eq(payments.orgId, orgId), eq(payments.visitId, v.id), isNull(payments.receivedAt), isNull(payments.voidedAt));
      const pending = await tx.select().from(payments).where(unconfirmed);
      const openPaise = pending.reduce((s, p) => s + p.amount, 0);
      const upiPaise = pendingUpi(v, openPaise);
      let tip: Partial<Pick<Visit, "tip" | "tipMethod" | "tipStylistId">> = {};
      if (input.how === "upi") {
        if (input.receivedPaise !== upiPaise) throw new StoreError(`Check that ${formatINR(upiPaise)} arrived in your UPI app, then tap Received`, 409);
        if (input.upiRefLast4 && !/^\d{4}$/.test(input.upiRefLast4)) throw new StoreError("Type the last 4 digits of the UPI reference, or leave it empty");
        await tx.update(payments).set({ receivedAt: now, receivedBy: actor.userId, ...(input.upiRefLast4 ? { upiRefLast4: input.upiRefLast4 } : {}) }).where(unconfirmed);
      } else {
        await tx.update(payments).set({ voidedAt: now }).where(unconfirmed);
        if (input.how === "due") {
          if (openPaise > 0) await addBillDue(tx, org, customer, { visitId: v.id, amountPaise: openPaise, allowOverLimit: input.allowOverLimit }, now, actor);
          // A tip that never came is no tip.
          if (v.tipMethod === "upi") tip = { tip: 0, tipMethod: null, tipStylistId: null };
        } else {
          if (openPaise > 0) await addPayments(tx, { orgId, customerId: customer.id, kind: "bill", parts: [{ method: input.how, amountPaise: openPaise }], visitId: v.id }, now, actor);
          if (v.tipMethod === "upi") tip = { tipMethod: input.how };
        }
      }
      await tx.update(visits).set({ status: "paid", paidAt: now, ...tip }).where(and(eq(visits.orgId, orgId), eq(visits.id, v.id)));
      const money = (await moneyOfVisits(tx, orgId, [v])).get(v.id)!;
      const recoveredPaise = await creditNudge(tx, org, v, now);
      const [review] = await tx.select({ token: reviews.token }).from(reviews).where(and(eq(reviews.orgId, orgId), eq(reviews.visitId, v.id)));
      await writeBillMessage(tx, org, { billNo: v.billNo, total: v.total, stylistName, reviewToken: review.token, parts: money.parts, duePaise: money.duePaise }, customer);
      return { visitId: v.id, billNo: v.billNo, total: v.total, payments: money.parts, duePaise: money.duePaise, recoveredPaise, reviewUrl: `${appUrl()}/r/${review.token}` };
    });
  });
}

/** A bill saved before the `payments` table: write down what it took, so that cancelling it can show the money going back. */
async function recordOldPayment(tx: Tx, v: Visit, now: Date) {
  let membershipId: string | null = null;
  if (v.paymentMethod === "wallet") {
    const [m] = await tx
      .select({ id: memberships.id })
      .from(memberships)
      .where(and(eq(memberships.orgId, v.orgId), eq(memberships.customerId, v.customerId), gt(memberships.expiresAt, v.createdAt)))
      .orderBy(desc(memberships.expiresAt))
      .limit(1);
    membershipId = m?.id ?? null;
  }
  const row = { id: newId(), orgId: v.orgId, customerId: v.customerId, kind: "bill" as const, method: v.paymentMethod, amount: v.total, visitId: v.id, membershipId, receivedAt: v.createdAt, createdAt: now };
  await tx.insert(payments).values(row);
}

/**
 * Cancel a wrong bill. The row and its number stay. Payments, dues, package sessions, wallet money and
 * commission go back, and the day close shows it. The app moves no money: the owner hands it back.
 */
export async function voidBill(db: DB, orgId: string, visitId: string, reasonInput: string, clock = new Date(), actor: Actor = DESK) {
  requireOwner(actor);
  const reason = cleanReason(reasonInput);
  return db.transaction(async (tx) => {
    const now = bookingTime(await lockOrg(tx, orgId), clock);
    const { v } = await visitForUpdate(tx, orgId, visitId);
    if (v.status === "void") throw new StoreError("This bill is already cancelled", 409);
    const ofVisit = and(eq(payments.orgId, orgId), eq(payments.visitId, v.id));
    const [saved, book, lines] = await Promise.all([
      tx.select({ id: payments.id }).from(payments).where(ofVisit).limit(1),
      tx.select().from(duesLedger).where(and(eq(duesLedger.orgId, orgId), eq(duesLedger.customerId, v.customerId))).orderBy(asc(duesLedger.createdAt)),
      tx.select({ cpId: visitLines.customerPackageId }).from(visitLines).where(and(eq(visitLines.orgId, orgId), eq(visitLines.visitId, v.id))),
    ]);
    const dues = book.filter((d) => d.visitId === v.id);
    if (saved.length === 0 && dues.length === 0 && v.total > 0) await recordOldPayment(tx, v, now);
    const undone = await tx.update(payments).set({ voidedAt: now }).where(and(ofVisit, isNull(payments.voidedAt))).returning();
    const giveBack = { cash: 0, upi: 0, card: 0 };
    for (const p of undone.filter((x) => x.receivedAt !== null)) {
      if (p.method !== "wallet") {
        giveBack[p.method] += p.amount;
      } else if (p.membershipId) {
        await tx.update(memberships).set({ walletBalancePaise: sql`${memberships.walletBalancePaise} + ${p.amount}` }).where(and(eq(memberships.orgId, orgId), eq(memberships.id, p.membershipId)));
      }
    }
    // A UPI or card tip came to the shop with this bill, so it goes back too. A cash tip is between the client and the barber.
    if (v.paidAt && (v.tipMethod === "upi" || v.tipMethod === "card")) giveBack[v.tipMethod] += v.tip;
    const used = lines.flatMap((l) => (l.cpId ? [l.cpId] : []));
    for (const cpId of new Set(used)) {
      const count = used.filter((id) => id === cpId).length;
      await tx.update(customerPackages).set({ sessionsLeft: sql`${customerPackages.sessionsLeft} + ${count}` }).where(and(eq(customerPackages.orgId, orgId), eq(customerPackages.id, cpId)));
    }
    // Money the owner had given up on was never paid, so it does not come back to the client.
    const due = duesBalance(dues) - writtenOffOf(v.id, book.map((d) => ({ ...d, at: d.createdAt.getTime() })));
    if (due > 0) await addDue(tx, { orgId, customerId: v.customerId, visitId: v.id, amount: -due, reason: "void", note: reason }, now, actor);
    // The client did not come back through this bill after all.
    await tx.update(rebookNudges).set({ bookedVisitId: null, recoveredPaise: 0 }).where(and(eq(rebookNudges.orgId, orgId), eq(rebookNudges.bookedVisitId, v.id)));
    await tx.update(visits).set({ status: "void", voidedAt: now, voidedBy: actor.userId, voidReason: reason }).where(and(eq(visits.orgId, orgId), eq(visits.id, v.id)));
    return { billNo: v.billNo, total: v.total, giveBack, sessionsReturned: used.length, duePaise: Math.max(0, due) };
  });
}

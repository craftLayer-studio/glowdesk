import { and, desc, eq, gt, gte, inArray, isNull, sql } from "drizzle-orm";
import {
  checkTender,
  formatINR,
  hasPhone,
  isWithinDiscountLimit,
  priceVisit,
  serviceGstPercent,
  singlePayment,
  sumByMethod,
  upiLink,
  type Bill,
  type ManualDiscount,
  type PaymentMethod,
  type PaymentPart,
} from "@/domain";
import type { Conn, DB, Tx } from "../db/client";
import { appointments, customerPackages, customers, memberships, membershipPlans, orgs, packages, queueEntries, reviews, services, stylists, visitLines, visits } from "../db/schema";
import { appUrl } from "../config";
import { billDocument, creditNudge, writeBillMessage } from "./bills";
import { addBillDue, duesFor } from "./dues";
import { notFound, StoreError } from "./errors";
import { bookingTime, DESK, lockOrg, once, type Actor } from "./guard";
import { newId, newToken } from "./ids";
import { addPayments } from "./payments";

export const MAX_TIP_PAISE = 1_000_000;

export interface TipInput {
  paise: number;
  method: Exclude<PaymentMethod, "wallet">;
  /** Missing: the main barber. */
  stylistId?: string;
}

export interface CheckoutInput {
  customerId: string;
  stylistId: string;
  serviceIds: string[];
  /** Who did each service, in the order of `serviceIds`. Null or missing: the main barber. */
  lineStylistIds?: (string | null)[];
  /** The whole amount by one method. `payments` replaces it when a bill is split. */
  method: PaymentMethod;
  payments?: PaymentPart[];
  /** The part that goes on the client's dues. */
  duePaise?: number;
  /** The owner agrees to dues above the shop's limit. */
  allowOverLimit?: boolean;
  discount?: ManualDiscount;
  tip?: TipInput;
  appointmentId?: string;
  queueEntryId?: string;
  /** The total the screen showed. Never used as the price, only checked against the server's total. */
  expectedTotalPaise?: number;
  /** UPI only: the amount staff saw arrive, tip included. Never used as the price, only checked. */
  receivedPaise?: number;
  /** Save the bill although the UPI money has not arrived. It stays `awaiting_payment` until somebody confirms it. */
  awaitUpi?: boolean;
  requestKey?: string;
}

async function loadStylists(conn: Conn, orgId: string, input: CheckoutInput) {
  const ids = [...new Set([input.stylistId, input.tip?.stylistId, ...(input.lineStylistIds ?? [])].filter((id): id is string => Boolean(id)))];
  const rows = await conn.select().from(stylists).where(and(eq(stylists.orgId, orgId), inArray(stylists.id, ids)));
  if (rows.length !== ids.length) throw notFound("Stylist");
  return new Map(rows.map((s) => [s.id, s]));
}

const ruleOf = (s: typeof stylists.$inferSelect) => ({ type: s.commissionType, serviceValue: s.commissionValue, packagePercent: s.packagePercent });

async function loadContext(conn: Conn, orgId: string, input: CheckoutInput, now: Date, actor: Actor) {
  if (input.serviceIds.length === 0 || input.serviceIds.length > 10) throw new StoreError("Add 1 to 10 services");
  if (input.tip && (!Number.isInteger(input.tip.paise) || input.tip.paise <= 0 || input.tip.paise > MAX_TIP_PAISE)) throw new StoreError(`A tip is ₹1 to ${formatINR(MAX_TIP_PAISE)}`);
  const [[org], [customer], team, menu] = await Promise.all([
    conn.select().from(orgs).where(eq(orgs.id, orgId)),
    conn.select().from(customers).where(and(eq(customers.orgId, orgId), eq(customers.id, input.customerId))),
    loadStylists(conn, orgId, input),
    conn.select().from(services).where(and(eq(services.orgId, orgId), inArray(services.id, input.serviceIds))),
  ]);
  if (!customer) throw notFound("Client");
  const stylist = team.get(input.stylistId)!;
  const lines = input.serviceIds.map((id, i) => {
    const s = menu.find((m) => m.id === id);
    if (!s) throw new StoreError("A service on this bill is not on the menu");
    const other = input.lineStylistIds?.[i];
    const helper = other && other !== stylist.id ? team.get(other)! : null;
    return {
      serviceId: s.id,
      name: s.name,
      price: s.pricePaise,
      commissionOverridePercent: s.commissionOverridePercent,
      durationMin: s.durationMin,
      stylistId: helper?.id ?? null,
      rule: helper ? ruleOf(helper) : undefined,
    };
  });
  const owned = await conn
    .select({ cp: customerPackages, serviceId: packages.serviceId, sessions: packages.sessions, name: packages.name })
    .from(customerPackages)
    .innerJoin(packages, eq(packages.id, customerPackages.packageId))
    .where(
      and(
        eq(customerPackages.orgId, orgId),
        eq(customerPackages.customerId, customer.id),
        isNull(customerPackages.voidedAt),
        gt(customerPackages.sessionsLeft, 0),
        gt(customerPackages.expiresAt, now),
      ),
    );
  const [member] = await conn
    .select({ m: memberships, name: membershipPlans.name })
    .from(memberships)
    .innerJoin(membershipPlans, eq(membershipPlans.id, memberships.planId))
    .where(and(eq(memberships.orgId, orgId), eq(memberships.customerId, customer.id), isNull(memberships.voidedAt), gt(memberships.expiresAt, now)))
    .orderBy(desc(memberships.expiresAt))
    .limit(1);
  const membership = member?.m;
  const bill = priceVisit({
    services: lines,
    packages: owned.map((o) => ({ id: o.cp.id, serviceId: o.serviceId, sessionsLeft: o.cp.sessionsLeft, expiresAt: o.cp.expiresAt.getTime(), sessionValue: Math.round(o.cp.pricePaise / o.sessions) })),
    membership: membership ? { id: membership.id, discountPercent: membership.discountPercent, walletBalance: membership.walletBalancePaise, expiresAt: membership.expiresAt.getTime() } : null,
    manualDiscount: input.discount,
    gstPercent: serviceGstPercent(org.gstin),
    rule: ruleOf(stylist),
    now: now.getTime(),
  });
  if (actor.role !== "owner" && !isWithinDiscountLimit(bill, org.staffDiscountLimitPercent)) {
    throw new StoreError(`You can give up to ${org.staffDiscountLimitPercent}% off. Ask the owner for more`, 403);
  }
  // "4 of 6 left", shown before the bill is saved and printed on it.
  const sessions = owned
    .filter((o) => bill.packageUses[o.cp.id])
    .map((o) => ({ customerPackageId: o.cp.id, name: o.name, sessions: o.sessions, leftBefore: o.cp.sessionsLeft, leftAfter: o.cp.sessionsLeft - bill.packageUses[o.cp.id] }));
  return { org, customer, stylist, bill, membership, membershipName: member?.name ?? null, sessions, serviceMinutes: lines.reduce((s, l) => s + l.durationMin, 0) };
}

function wrapBillError<T>(fn: () => Promise<T>): Promise<T> {
  return fn().catch((err: unknown) => {
    if (err instanceof Error && err.constructor.name === "BillError") throw new StoreError(err.message);
    throw err;
  });
}

/** How this bill will be paid: the split that staff typed, or everything by one method. */
function tenderOf(input: CheckoutInput, bill: Bill, walletBalance: number | null) {
  const duePaise = input.duePaise ?? 0;
  const parts = input.payments ?? singlePayment(input.method, bill.total - duePaise);
  checkTender({ total: bill.total, payments: parts, duePaise, walletBalance });
  /** What the client pays by UPI in one scan, a UPI tip included. */
  const upiPaise = sumByMethod(parts, "upi") + (input.tip?.method === "upi" ? input.tip.paise : 0);
  return { parts, duePaise, upiPaise };
}

/**
 * Price a bill without saving (for the checkout preview). Server-side prices only.
 * For UPI it also gives the payment link for the exact amount, so the client pays before the bill is saved.
 */
export async function previewCheckout(db: DB, orgId: string, input: CheckoutInput, now = new Date(), actor: Actor = DESK) {
  return wrapBillError(async () => {
    const { org, customer, bill, membership, membershipName, sessions } = await loadContext(db, orgId, input, now, actor);
    const { upiPaise } = tenderOf(input, bill, membership?.walletBalancePaise ?? null);
    const owesPaise = (await duesFor(db, orgId, [customer.id])).get(customer.id) ?? 0;
    return {
      ...billDocument(org),
      bill,
      sessions,
      wallet: membership ? { name: membershipName!, balancePaise: membership.walletBalancePaise } : null,
      dues: { canOwe: hasPhone(customer.phone), owesPaise, limitPaise: org.duesLimitPaise },
      staffDiscountLimitPercent: org.staffDiscountLimitPercent,
      upiPaise,
      upiLink: org.upiVpa !== "" && upiPaise > 0 ? upiLink({ vpa: org.upiVpa, payeeName: org.name, amount: upiPaise, note: "Salon bill" }) : null,
    };
  });
}

/** A UPI bill counts as paid only when staff confirm that the exact amount arrived. */
function requireUpiReceived(input: CheckoutInput, upiPaise: number) {
  if (upiPaise === 0 || input.awaitUpi || input.receivedPaise === upiPaise) return;
  if (input.receivedPaise === undefined) throw new StoreError("Show the UPI QR first, then tap Received. If you see no QR, reload this page", 409);
  throw new StoreError(`Not saved: the UPI amount is now ${formatINR(upiPaise)}, not ${formatINR(input.receivedPaise)}. Tell the client and show the new QR`, 409);
}

function requireSameTotal(input: CheckoutInput, total: number) {
  if (input.expectedTotalPaise === undefined || input.expectedTotalPaise === total) return;
  throw new StoreError(`Not saved: the bill is now ${formatINR(total)}, not ${formatINR(input.expectedTotalPaise)}. A price, package or wallet changed. Check it and try again`, 409);
}

async function closeSource(tx: Tx, orgId: string, input: CheckoutInput, customerId: string, now: Date) {
  if (input.appointmentId) {
    const [a] = await tx.select().from(appointments).where(and(eq(appointments.orgId, orgId), eq(appointments.id, input.appointmentId)));
    if (!a || a.customerId !== customerId) throw notFound("Appointment");
    if (!["booked", "checked_in"].includes(a.status)) throw new StoreError("This appointment is already closed", 409);
    await tx.update(appointments).set({ status: "completed" }).where(and(eq(appointments.orgId, orgId), eq(appointments.id, a.id)));
  }
  if (input.queueEntryId) {
    const [q] = await tx.select().from(queueEntries).where(and(eq(queueEntries.orgId, orgId), eq(queueEntries.id, input.queueEntryId)));
    if (!q || q.customerId !== customerId) throw notFound("Queue entry");
    if (q.status !== "in_chair") throw new StoreError("Start this client before checkout", 409);
    await tx.update(queueEntries).set({ status: "done", doneAt: now }).where(and(eq(queueEntries.orgId, orgId), eq(queueEntries.id, q.id)));
  }
}

/** Take the package sessions and the wallet money. Neither can go below zero. */
async function usePrepaid(tx: Tx, orgId: string, bill: Bill, membershipId: string | null, walletPaise: number) {
  for (const [cpId, used] of Object.entries(bill.packageUses)) {
    const taken = await tx
      .update(customerPackages)
      .set({ sessionsLeft: sql`${customerPackages.sessionsLeft} - ${used}` })
      .where(and(eq(customerPackages.orgId, orgId), eq(customerPackages.id, cpId), gte(customerPackages.sessionsLeft, used)))
      .returning({ id: customerPackages.id });
    if (taken.length === 0) throw new StoreError("This package has no session left. Check the bill again", 409);
  }
  if (walletPaise > 0 && membershipId) {
    const taken = await tx
      .update(memberships)
      .set({ walletBalancePaise: sql`${memberships.walletBalancePaise} - ${walletPaise}` })
      .where(and(eq(memberships.orgId, orgId), eq(memberships.id, membershipId), gte(memberships.walletBalancePaise, walletPaise)))
      .returning({ id: memberships.id });
    if (taken.length === 0) throw new StoreError("The wallet has too little money now. Check the bill again", 409);
  }
}

/**
 * Close a visit: save the bill and lines, the payments and dues, use package sessions, debit the wallet,
 * close the appointment or queue entry, credit any open rebooking nudge as recovered (demo salon only),
 * and write the bill plus a review request to the outbox (if the client allowed service updates).
 */
export async function checkout(db: DB, orgId: string, input: CheckoutInput, clock = new Date(), actor: Actor = DESK) {
  return wrapBillError(() =>
    db.transaction(async (tx) => {
      // One checkout at a time per salon: a second tap sees the closed visit, and bill numbers and prepaid balances stay right.
      const now = bookingTime(await lockOrg(tx, orgId), clock);
      return once(tx, orgId, input.requestKey, async () => {
        const { org, customer, stylist, bill, membership, sessions, serviceMinutes } = await loadContext(tx, orgId, input, now, actor);
        requireSameTotal(input, bill.total);
        const { parts, duePaise, upiPaise } = tenderOf(input, bill, membership?.walletBalancePaise ?? null);
        requireUpiReceived(input, upiPaise);
        const isAwaiting = input.awaitUpi === true && upiPaise > 0;
        await closeSource(tx, orgId, input, customer.id, now);
        const [{ n }] = await tx.select({ n: sql<number>`coalesce(max(${visits.billNo}), 0)::int` }).from(visits).where(eq(visits.orgId, orgId));
        const visitId = newId();
        const biggest = [...parts].sort((a, b) => b.amountPaise - a.amountPaise)[0];
        await tx.insert(visits).values({
          id: visitId,
          orgId,
          customerId: customer.id,
          stylistId: stylist.id,
          appointmentId: input.appointmentId ?? null,
          queueEntryId: input.queueEntryId ?? null,
          subtotal: bill.subtotal,
          discount: bill.discount,
          manualDiscount: bill.manualDiscount,
          taxable: bill.taxable,
          gst: bill.gst,
          total: bill.total,
          commission: bill.commission,
          serviceMinutes,
          paymentMethod: biggest?.method ?? input.method,
          billNo: n + 1,
          status: isAwaiting ? "awaiting_payment" : "paid",
          paidAt: isAwaiting ? null : now,
          tip: input.tip?.paise ?? 0,
          tipMethod: input.tip?.method ?? null,
          tipStylistId: input.tip ? input.tip.stylistId ?? stylist.id : null,
          createdBy: actor.userId,
          createdAt: now,
        });
        await tx.insert(visitLines).values(bill.lines.map((l) => ({ id: newId(), orgId, visitId, ...l })));
        await usePrepaid(tx, orgId, bill, membership?.id ?? null, sumByMethod(parts, "wallet"));
        await addPayments(tx, { orgId, customerId: customer.id, kind: "bill", parts, visitId, membershipId: membership?.id, awaitUpi: isAwaiting }, now, actor);
        if (duePaise > 0) await addBillDue(tx, org, customer, { visitId, amountPaise: duePaise, allowOverLimit: input.allowOverLimit }, now, actor);
        const reviewToken = newToken();
        await tx.insert(reviews).values({ id: newId(), orgId, visitId, customerId: customer.id, token: reviewToken, requestedAt: now });
        const recoveredPaise = isAwaiting ? 0 : await creditNudge(tx, org, { id: visitId, customerId: customer.id, total: bill.total }, now);
        if (!isAwaiting) await writeBillMessage(tx, org, { billNo: n + 1, total: bill.total, stylistName: stylist.name, reviewToken, parts, duePaise }, customer);
        return {
          visitId,
          billNo: n + 1,
          ...billDocument(org),
          bill,
          status: isAwaiting ? ("awaiting_payment" as const) : ("paid" as const),
          payments: parts,
          duePaise,
          upiPaise,
          tipPaise: input.tip?.paise ?? 0,
          sessions,
          recoveredPaise,
          reviewUrl: `${appUrl()}/r/${reviewToken}`,
        };
      });
    }),
  );
}

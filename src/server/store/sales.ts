import { and, eq, ne } from "drizzle-orm";
import { DAY_MS, formatINR, saleCommission, type PaymentMethod } from "@/domain";
import type { DB, Tx } from "../db/client";
import { customerPackages, customers, membershipPlans, memberships, packages, payments, stylists, visitLines, visits } from "../db/schema";
import { notFound, StoreError } from "./errors";
import { bookingTime, cleanReason, DESK, lockOrg, once, requireOwner, type Actor } from "./guard";
import { newId } from "./ids";
import { addPayments } from "./payments";

export interface SaleInput {
  customerId: string;
  kind: "package" | "membership";
  planId: string;
  stylistId?: string;
  method: Exclude<PaymentMethod, "wallet">;
  /** UPI only: the amount staff saw arrive. Checked against the plan's price. */
  receivedPaise?: number;
  requestKey?: string;
}

async function planOf(tx: Tx, orgId: string, input: SaleInput) {
  if (input.kind === "package") {
    const [p] = await tx.select().from(packages).where(and(eq(packages.orgId, orgId), eq(packages.id, input.planId), eq(packages.active, true)));
    if (!p) throw notFound("Package");
    return { kind: "package" as const, plan: p };
  }
  const [plan] = await tx.select().from(membershipPlans).where(and(eq(membershipPlans.orgId, orgId), eq(membershipPlans.id, input.planId), eq(membershipPlans.active, true)));
  if (!plan) throw notFound("Membership plan");
  return { kind: "membership" as const, plan };
}

/** Sell a package (prepaid sessions) or a membership (wallet credit + discount) to a client. */
export async function sellPlan(db: DB, orgId: string, input: SaleInput, clock = new Date(), actor: Actor = DESK) {
  return db.transaction(async (tx) => {
    const now = bookingTime(await lockOrg(tx, orgId), clock);
    return once(tx, orgId, input.requestKey, async () => {
      const [customer] = await tx.select().from(customers).where(and(eq(customers.orgId, orgId), eq(customers.id, input.customerId)));
      if (!customer) throw notFound("Client");
      let seller = null;
      if (input.stylistId) {
        [seller] = await tx.select().from(stylists).where(and(eq(stylists.orgId, orgId), eq(stylists.id, input.stylistId)));
        if (!seller) throw notFound("Stylist");
      }
      const rule = seller ? { type: seller.commissionType, serviceValue: seller.commissionValue, packagePercent: seller.packagePercent } : null;
      const sold = await planOf(tx, orgId, input);
      const pricePaise = sold.plan.pricePaise;
      if (input.method === "upi" && input.receivedPaise !== pricePaise) throw new StoreError(`Show the UPI QR for ${formatINR(pricePaise)} first, then tap Received`, 409);
      const id = newId();
      const common = {
        id,
        orgId,
        customerId: customer.id,
        expiresAt: new Date(now.getTime() + sold.plan.validityDays * DAY_MS),
        soldByStylistId: seller?.id ?? null,
        pricePaise,
        commission: rule ? saleCommission(rule, pricePaise) : 0,
        paymentMethod: input.method,
        createdAt: now,
      };
      if (sold.kind === "package") {
        await tx.insert(customerPackages).values({ ...common, packageId: sold.plan.id, sessionsLeft: sold.plan.sessions });
      } else {
        await tx.insert(memberships).values({ ...common, planId: sold.plan.id, walletBalancePaise: sold.plan.walletCreditPaise, discountPercent: sold.plan.discountPercent });
      }
      const parts = pricePaise > 0 ? [{ method: input.method, amountPaise: pricePaise }] : [];
      await addPayments(tx, { orgId, customerId: customer.id, kind: "plan_sale", parts, ...(sold.kind === "package" ? { customerPackageId: id } : { membershipId: id }) }, now, actor);
      return { id, pricePaise };
    });
  });
}

/**
 * Cancel a package or membership that was sold by mistake. Only while nothing of it is used:
 * after that the owner cancels the bills that used it first.
 */
export async function cancelSale(db: DB, orgId: string, kind: SaleInput["kind"], id: string, reasonInput: string, clock = new Date(), actor: Actor = DESK) {
  requireOwner(actor);
  const voidReason = cleanReason(reasonInput);
  return db.transaction(async (tx) => {
    const now = bookingTime(await lockOrg(tx, orgId), clock);
    const sale = kind === "package" ? await soldPackage(tx, orgId, id) : await soldMembership(tx, orgId, id);
    if (sale.voidedAt) throw new StoreError("This sale is already cancelled", 409);
    if (sale.isUsed) throw new StoreError("Part of this plan is already used. Cancel the bills that used it first", 409);
    const patch = { voidedAt: now, voidedBy: actor.userId, voidReason };
    const giveBackPaise = sale.isImported ? 0 : sale.pricePaise;
    const table = kind === "package" ? customerPackages : memberships;
    await tx.update(table).set(patch).where(and(eq(table.orgId, orgId), eq(table.id, id)));
    const column = kind === "package" ? payments.customerPackageId : payments.membershipId;
    const ofSale = and(eq(payments.orgId, orgId), eq(payments.kind, "plan_sale"), eq(column, id));
    const undone = await tx.update(payments).set({ voidedAt: now }).where(ofSale).returning();
    if (undone.length === 0 && giveBackPaise > 0) {
      // Sold before the `payments` table: write the old payment down, so the day close can show it going back.
      const method = sale.paymentMethod as Exclude<PaymentMethod, "wallet">;
      const link = kind === "package" ? { customerPackageId: id } : { membershipId: id };
      await tx.insert(payments).values({ id: newId(), orgId, customerId: sale.customerId, kind: "plan_sale", method, amount: sale.pricePaise, ...link, receivedAt: sale.createdAt, voidedAt: now, createdAt: now });
    }
    return { giveBackPaise, method: sale.paymentMethod };
  });
}

async function soldPackage(tx: Tx, orgId: string, id: string) {
  const [row] = await tx
    .select({ cp: customerPackages, sessions: packages.sessions })
    .from(customerPackages)
    .innerJoin(packages, eq(packages.id, customerPackages.packageId))
    .where(and(eq(customerPackages.orgId, orgId), eq(customerPackages.id, id)));
  if (!row) throw notFound("Package");
  // A package from an old client list was paid before GlowDesk, and part of it may have been used before too. Only our own bills count.
  if (row.cp.importBatchId) return { ...row.cp, isImported: true, isUsed: await isOnBill(tx, orgId, id) };
  return { ...row.cp, isImported: false, isUsed: row.cp.sessionsLeft < row.sessions };
}

async function isOnBill(tx: Tx, orgId: string, customerPackageId: string) {
  const [line] = await tx
    .select({ id: visitLines.id })
    .from(visitLines)
    .innerJoin(visits, eq(visits.id, visitLines.visitId))
    .where(and(eq(visitLines.orgId, orgId), eq(visitLines.customerPackageId, customerPackageId), ne(visits.status, "void")))
    .limit(1);
  return line !== undefined;
}

async function soldMembership(tx: Tx, orgId: string, id: string) {
  const [row] = await tx
    .select({ m: memberships, credit: membershipPlans.walletCreditPaise })
    .from(memberships)
    .innerJoin(membershipPlans, eq(membershipPlans.id, memberships.planId))
    .where(and(eq(memberships.orgId, orgId), eq(memberships.id, id)));
  if (!row) throw notFound("Membership");
  return { ...row.m, isImported: false, isUsed: row.m.walletBalancePaise < row.credit };
}

import { serviceCommission, type CommissionRule } from "./commission";
import { percentOf, splitPaise, type Paise } from "./money";

export const PAYMENT_METHODS = ["cash", "upi", "card", "wallet"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export interface BillService {
  serviceId: string;
  name: string;
  price: Paise;
  commissionOverridePercent: number | null;
  /** The barber who did this line, when it is not the main one. */
  stylistId?: string | null;
  /** That barber's commission rule. Missing: the main barber's rule. */
  rule?: CommissionRule;
}

/** A discount somebody typed at the counter. */
export type ManualDiscount = { kind: "amount"; paise: Paise } | { kind: "percent"; percent: number };

export interface OwnedPackage {
  id: string;
  serviceId: string;
  sessionsLeft: number;
  expiresAt: number;
  /** Package price divided by its sessions; used for commission on redemptions. */
  sessionValue: Paise;
}

export interface ActiveMembership {
  id: string;
  discountPercent: number;
  walletBalance: Paise;
  expiresAt: number;
}

export interface BillLine {
  serviceId: string;
  name: string;
  listPrice: Paise;
  discount: Paise;
  net: Paise;
  /** Set when a package session paid for this line. */
  customerPackageId: string | null;
  /** Null: the main barber of the bill. */
  stylistId: string | null;
  commission: Paise;
}

export interface Bill {
  lines: BillLine[];
  subtotal: Paise;
  /** Everything taken off: packages, membership and the manual discount. */
  discount: Paise;
  /** The part of `discount` that somebody typed at the counter. */
  manualDiscount: Paise;
  taxable: Paise;
  gst: Paise;
  total: Paise;
  commission: Paise;
  /** Sessions to deduct per customer package id. */
  packageUses: Record<string, number>;
}

export class BillError extends Error {}

function manualDiscountPaise(net: Paise, d: ManualDiscount | undefined): Paise {
  if (!d) return 0;
  if (d.kind === "percent") {
    if (!Number.isFinite(d.percent) || d.percent < 0 || d.percent > 100) throw new BillError("Discount must be 0 to 100%");
    return percentOf(net, d.percent);
  }
  if (!Number.isInteger(d.paise) || d.paise < 0) throw new BillError("Type the discount in rupees");
  if (d.paise > net) throw new BillError("The discount is more than the bill");
  return d.paise;
}

/** Staff may give a small discount alone. Anything above the shop's limit needs the owner. */
export function isWithinDiscountLimit(bill: Pick<Bill, "manualDiscount" | "taxable">, limitPercent: number): boolean {
  return bill.manualDiscount * 100 <= (bill.taxable + bill.manualDiscount) * limitPercent;
}

/**
 * Price a visit. Order of benefits per line: an unexpired package session for that
 * service first, soonest expiry first (line becomes free), otherwise the membership discount.
 * The manual discount comes next and is shared over the lines by value.
 * GST is added on the discounted (taxable) amount. Commission is on pre-tax value.
 */
export function priceVisit(input: {
  services: readonly BillService[];
  packages: readonly OwnedPackage[];
  membership: ActiveMembership | null;
  manualDiscount?: ManualDiscount;
  /** From serviceGstPercent(). */
  gstPercent: number;
  rule: CommissionRule;
  now: number;
}): Bill {
  if (input.services.length === 0) throw new BillError("Add at least one service");
  const packages = input.packages.filter((p) => p.expiresAt > input.now && p.sessionsLeft > 0).sort((a, b) => a.expiresAt - b.expiresAt);
  const remaining = new Map(packages.map((p) => [p.id, p.sessionsLeft]));
  const membership = input.membership && input.membership.expiresAt > input.now ? input.membership : null;
  const packageUses: Record<string, number> = {};
  const priced = input.services.map((s) => {
    const pkg = packages.find((p) => p.serviceId === s.serviceId && (remaining.get(p.id) ?? 0) > 0);
    if (pkg) {
      remaining.set(pkg.id, (remaining.get(pkg.id) ?? 0) - 1);
      packageUses[pkg.id] = (packageUses[pkg.id] ?? 0) + 1;
      return { s, pkg, net: 0 };
    }
    return { s, pkg: null, net: s.price - (membership ? percentOf(s.price, membership.discountPercent) : 0) };
  });
  const manualDiscount = manualDiscountPaise(priced.reduce((sum, l) => sum + l.net, 0), input.manualDiscount);
  const cuts = splitPaise(manualDiscount, priced.map((l) => l.net));
  const lines: BillLine[] = priced.map(({ s, pkg, net: before }, i) => {
    const net = before - cuts[i];
    return {
      serviceId: s.serviceId,
      name: s.name,
      listPrice: s.price,
      discount: s.price - net,
      net,
      customerPackageId: pkg?.id ?? null,
      stylistId: s.stylistId ?? null,
      commission: serviceCommission(s.rule ?? input.rule, pkg ? pkg.sessionValue : net, s.commissionOverridePercent),
    };
  });
  const subtotal = lines.reduce((s, l) => s + l.listPrice, 0);
  const discount = lines.reduce((s, l) => s + l.discount, 0);
  const taxable = subtotal - discount;
  const gst = percentOf(taxable, input.gstPercent);
  return {
    lines,
    subtotal,
    discount,
    manualDiscount,
    taxable,
    gst,
    total: taxable + gst,
    commission: lines.reduce((s, l) => s + l.commission, 0),
    packageUses,
  };
}

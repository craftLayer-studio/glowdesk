import { and, asc, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { formatINR, hasPhone, waMeLink } from "@/domain";
import type { DB } from "../db/client";
import { customerPackages, customers, membershipPlans, memberships, orgs, packages, services, stylists, visitLines, visits } from "../db/schema";
import { consentFor, consentHistory, recordConsent } from "./customers";
import { duesDetail, duesFor } from "./dues";
import { notFound, StoreError } from "./errors";
import { moneyOfVisits } from "./payments";

/** Client list with spend, visit count, last visit, dues and consent. Cancelled and unpaid bills do not count. */
export async function clientList(db: DB, orgId: string) {
  const rows = await db
    .select({
      id: customers.id,
      name: customers.name,
      phone: customers.phone,
      createdAt: customers.createdAt,
      lastVisitOn: customers.lastVisitOn,
      visits: sql<number>`count(${visits.id})::int`,
      spend: sql<number>`coalesce(sum(${visits.total}), 0)::int`,
      lastVisit: sql<Date | null>`max(${visits.createdAt})`,
    })
    .from(customers)
    .leftJoin(visits, and(eq(visits.customerId, customers.id), eq(visits.orgId, orgId), eq(visits.status, "paid")))
    .where(eq(customers.orgId, orgId))
    .groupBy(customers.id)
    .orderBy(desc(sql`max(${visits.createdAt})`), asc(customers.name));
  const ids = rows.map((r) => r.id);
  const [consent, dues] = await Promise.all([consentFor(db, orgId, ids), duesFor(db, orgId, ids)]);
  return rows.map((r) => ({
    ...r,
    owes: dues.get(r.id) ?? 0,
    createdAt: r.createdAt.getTime(),
    lastVisit: r.lastVisit ? new Date(r.lastVisit).getTime() : null,
    serviceUpdates: consent.get(r.id)?.service_updates ?? false,
    marketing: consent.get(r.id)?.marketing ?? false,
  }));
}

export async function clientDetail(db: DB, orgId: string, customerId: string, now = new Date()) {
  const [c] = await db.select().from(customers).where(and(eq(customers.orgId, orgId), eq(customers.id, customerId)));
  if (!c) throw notFound("Client");
  const [[org], [oldService], history, lines, pkgs, mems, consents, dues] = await Promise.all([
    db.select().from(orgs).where(eq(orgs.id, orgId)),
    db.select({ name: services.name }).from(services).where(and(eq(services.orgId, orgId), eq(services.id, c.lastServiceId ?? ""))),
    db
      .select({ v: visits, stylistName: stylists.name })
      .from(visits)
      .innerJoin(stylists, eq(stylists.id, visits.stylistId))
      .where(and(eq(visits.orgId, orgId), eq(visits.customerId, customerId)))
      .orderBy(desc(visits.createdAt)),
    db.select({ visitId: visitLines.visitId, name: visitLines.name }).from(visitLines).innerJoin(visits, eq(visits.id, visitLines.visitId)).where(and(eq(visitLines.orgId, orgId), eq(visits.customerId, customerId))),
    db
      .select({ cp: customerPackages, name: packages.name, sessions: packages.sessions })
      .from(customerPackages)
      .innerJoin(packages, eq(packages.id, customerPackages.packageId))
      .where(and(eq(customerPackages.orgId, orgId), eq(customerPackages.customerId, customerId), isNull(customerPackages.voidedAt), gt(customerPackages.expiresAt, now))),
    db
      .select({ m: memberships, name: membershipPlans.name })
      .from(memberships)
      .innerJoin(membershipPlans, eq(membershipPlans.id, memberships.planId))
      .where(and(eq(memberships.orgId, orgId), eq(memberships.customerId, customerId), isNull(memberships.voidedAt), gt(memberships.expiresAt, now))),
    consentHistory(db, orgId, customerId),
    duesDetail(db, orgId, customerId),
  ]);
  const money = await moneyOfVisits(db, orgId, history.map((h) => h.v));
  const paidBills = history.filter((h) => h.v.status === "paid");
  const consent = (await consentFor(db, orgId, [customerId])).get(customerId)!;
  const fav = new Map<string, number>();
  for (const h of paidBills) fav.set(h.stylistName, (fav.get(h.stylistName) ?? 0) + 1);
  return {
    id: c.id,
    name: c.name,
    phone: c.phone,
    notes: c.notes,
    consent,
    /** What the owner's old list said. Real visits are in `visits`. */
    fromOldList: c.lastVisitOn || c.birthdayMd ? { lastVisitOn: c.lastVisitOn, lastService: oldService?.name ?? null, birthdayMd: c.birthdayMd } : null,
    favouriteStylist: [...fav.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
    spend: paidBills.reduce((s, h) => s + h.v.total, 0),
    visits: history.map((h) => ({
      id: h.v.id,
      billNo: h.v.billNo,
      at: h.v.createdAt.getTime(),
      total: h.v.total,
      stylistName: h.stylistName,
      status: h.v.status,
      voidReason: h.v.voidReason,
      payments: money.get(h.v.id)!.parts,
      duePaise: money.get(h.v.id)!.duePaise,
      services: lines.filter((l) => l.visitId === h.v.id).map((l) => l.name),
    })),
    dues: {
      ...dues,
      reminderLink:
        dues.owes > 0 && hasPhone(c.phone)
          ? waMeLink(c.phone, `Namaste ${c.name.split(" ")[0]}, ${formatINR(dues.owes)} is pending at ${org.name}. You can pay by UPI or cash on your next visit. Thank you.`)
          : null,
    },
    packages: pkgs.map((p) => ({ id: p.cp.id, name: p.name, sessionsLeft: p.cp.sessionsLeft, sessions: p.sessions, expiresAt: p.cp.expiresAt.getTime(), isImported: p.cp.importBatchId !== null })),
    memberships: mems.map((m) => ({ id: m.m.id, name: m.name, walletBalance: m.m.walletBalancePaise, discountPercent: m.m.discountPercent, expiresAt: m.m.expiresAt.getTime() })),
    consentLog: consents.map((r) => ({ purpose: r.purpose, granted: r.granted, channel: r.channel, noticeVersion: r.noticeVersion, at: r.createdAt.getTime() })),
  };
}

export async function updateClientNotes(db: DB, orgId: string, customerId: string, notes: string) {
  if (notes.length > 2000) throw new StoreError("Notes are limited to 2,000 characters");
  const res = await db.update(customers).set({ notes }).where(and(eq(customers.orgId, orgId), eq(customers.id, customerId))).returning({ id: customers.id });
  if (res.length === 0) throw notFound("Client");
  return { ok: true };
}

/** Staff records a consent change the client asked for (for example "stop offers"). */
export async function setClientConsent(db: DB, orgId: string, customerId: string, purpose: "service_updates" | "marketing", granted: boolean) {
  const [c] = await db.select({ id: customers.id, phone: customers.phone }).from(customers).where(and(eq(customers.orgId, orgId), eq(customers.id, customerId)));
  if (!c) throw notFound("Client");
  if (granted && !hasPhone(c.phone)) throw new StoreError("This client has no phone number, so there is nothing to send messages to");
  await recordConsent(db, orgId, customerId, purpose, granted, "staff");
  return { ok: true };
}

export async function lookupServices(db: DB, orgId: string) {
  return db.select().from(services).where(eq(services.orgId, orgId)).orderBy(asc(services.sort));
}

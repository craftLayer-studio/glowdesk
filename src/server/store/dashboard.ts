import { and, desc, eq, gte, isNotNull, isNull, sql } from "drizzle-orm";
import { averageRating, canClaimRecovery, chairUtilisation, DAY_MS, repeatRate, revenueByStylist, shareVisit, startOfDayIST, type HelperLine, type VisitFact } from "@/domain";
import type { DB } from "../db/client";
import { customerPackages, duesLedger, memberships, orgs, outbox, rebookNudges, reviews, stylists, visitLines, visits } from "../db/schema";

/** Owner dashboard for the last `days` days (IST calendar days, today included). Cancelled bills and bills still waiting for UPI are not revenue. */
export async function dashboard(db: DB, orgId: string, days = 30, now = Date.now()) {
  const since = new Date(startOfDayIST(now) - (days - 1) * DAY_MS);
  const [[org], all, team, nudges, revs, pkgSales, memSales, mkt, helpers, dues] = await Promise.all([
    db.select().from(orgs).where(eq(orgs.id, orgId)),
    db.select().from(visits).where(and(eq(visits.orgId, orgId), eq(visits.status, "paid"))),
    db.select().from(stylists).where(eq(stylists.orgId, orgId)),
    db.select().from(rebookNudges).where(and(eq(rebookNudges.orgId, orgId), gte(rebookNudges.sentAt, since))),
    db.select().from(reviews).where(and(eq(reviews.orgId, orgId), gte(reviews.requestedAt, since))).orderBy(desc(reviews.requestedAt)),
    db.select({ total: sql<number>`coalesce(sum(${customerPackages.pricePaise}),0)::int`, commission: sql<number>`coalesce(sum(${customerPackages.commission}),0)::int`, stylistId: customerPackages.soldByStylistId }).from(customerPackages).where(and(eq(customerPackages.orgId, orgId), isNull(customerPackages.voidedAt), isNull(customerPackages.importBatchId), gte(customerPackages.createdAt, since))).groupBy(customerPackages.soldByStylistId),
    db.select({ total: sql<number>`coalesce(sum(${memberships.pricePaise}),0)::int`, commission: sql<number>`coalesce(sum(${memberships.commission}),0)::int`, stylistId: memberships.soldByStylistId }).from(memberships).where(and(eq(memberships.orgId, orgId), isNull(memberships.voidedAt), gte(memberships.createdAt, since))).groupBy(memberships.soldByStylistId),
    db.select({ n: sql<number>`count(*)::int` }).from(outbox).where(and(eq(outbox.orgId, orgId), eq(outbox.purpose, "marketing"), gte(outbox.createdAt, since))),
    db
      .select({ visitId: visitLines.visitId, stylistId: visitLines.stylistId, net: visitLines.net, commission: visitLines.commission })
      .from(visitLines)
      .innerJoin(visits, eq(visits.id, visitLines.visitId))
      .where(and(eq(visitLines.orgId, orgId), isNotNull(visitLines.stylistId), gte(visits.createdAt, since))),
    db.select({ owes: sql<number>`sum(${duesLedger.amount})::float8` }).from(duesLedger).where(eq(duesLedger.orgId, orgId)).groupBy(duesLedger.customerId),
  ]);
  const facts: (VisitFact & { id: string })[] = all.map((v) => ({ id: v.id, customerId: v.customerId, stylistId: v.stylistId, total: v.total, taxable: v.taxable, commission: v.commission, serviceMinutes: v.serviceMinutes, at: v.createdAt.getTime() }));
  const period = facts.filter((f) => f.at >= since.getTime());
  const todayStart = startOfDayIST(now);
  const today = facts.filter((f) => f.at >= todayStart);
  const openMinutes = org.closeMinute - org.openMinute;
  const sales = new Map<string, { total: number; commission: number }>();
  for (const s of [...pkgSales, ...memSales]) {
    if (!s.stylistId) continue;
    const cur = sales.get(s.stylistId) ?? { total: 0, commission: 0 };
    sales.set(s.stylistId, { total: cur.total + s.total, commission: cur.commission + s.commission });
  }
  const helpersOf = new Map<string, HelperLine[]>();
  for (const h of helpers) helpersOf.set(h.visitId, [...(helpersOf.get(h.visitId) ?? []), { stylistId: h.stylistId!, net: h.net, commission: h.commission }]);
  const byStylist = revenueByStylist(period.flatMap((f) => shareVisit(f, helpersOf.get(f.id) ?? [])));
  const owing = dues.filter((d) => d.owes > 0);
  const answered = revs.filter((r) => r.rating !== null);
  return {
    days,
    isDemo: org.isDemo,
    revenue: period.reduce((s, f) => s + f.total, 0),
    visits: period.length,
    todayRevenue: today.reduce((s, f) => s + f.total, 0),
    todayVisits: today.length,
    chairUtilisation: chairUtilisation(period.reduce((s, f) => s + f.serviceMinutes, 0), org.chairs, openMinutes, days),
    todayUtilisation: chairUtilisation(today.reduce((s, f) => s + f.serviceMinutes, 0), org.chairs, openMinutes, 1),
    repeatRate: repeatRate(period, facts),
    planSales: [...pkgSales, ...memSales].reduce((s, p) => s + p.total, 0),
    dues: { clients: owing.length, totalPaise: owing.reduce((s, d) => s + d.owes, 0) },
    byStylist: team.map((t) => {
      const r = byStylist.find((b) => b.stylistId === t.id);
      const s = sales.get(t.id);
      return { stylistId: t.id, name: t.name, visits: r?.visits ?? 0, revenue: r?.revenue ?? 0, serviceCommission: r?.commission ?? 0, salesCommission: s?.commission ?? 0 };
    }).sort((a, b) => b.revenue - a.revenue),
    nudges: {
      /** Written to the simulated outbox. Nobody received them. */
      written: nudges.length,
      converted: nudges.filter((n) => n.bookedVisitId).length,
      recoveredPaise: canClaimRecovery(org) ? nudges.reduce((s, n) => s + n.recoveredPaise, 0) : 0,
      marketingMessages: mkt[0]?.n ?? 0,
    },
    reviews: {
      requested: revs.length,
      answered: answered.length,
      average: averageRating(answered.map((r) => r.rating!)),
      feedback: answered.slice(0, 20).map((r) => ({ id: r.id, rating: r.rating!, comment: r.comment, at: r.answeredAt?.getTime() ?? 0 })),
    },
  };
}

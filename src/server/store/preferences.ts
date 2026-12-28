import { and, eq } from "drizzle-orm";
import type { Conn, DB } from "../db/client";
import { customers, orgs } from "../db/schema";
import { consentFor, consentHistory, recordConsent } from "./customers";
import { notFound, StoreError } from "./errors";
import { lockOrg } from "./guard";

async function byToken(conn: Conn, token: string) {
  const [row] = await conn.select({ c: customers, org: orgs }).from(customers).innerJoin(orgs, eq(orgs.id, customers.orgId)).where(eq(customers.preferenceToken, token));
  if (!row) throw notFound("Page");
  return row;
}

/** What the page behind the notice shows. Never the client's name or phone: the link can be passed on. */
export async function preferences(db: DB, token: string) {
  const { c, org } = await byToken(db, token);
  const [consent, history] = await Promise.all([consentFor(db, org.id, [c.id]), consentHistory(db, org.id, c.id)]);
  const now = consent.get(c.id)!;
  return {
    salonName: org.name,
    isDemo: org.isDemo,
    hasAnswered: history.length > 0,
    serviceUpdates: now.service_updates,
    marketing: now.marketing,
    /** Offers were answered before and are off now. This page cannot bring them back. */
    isMarketingLocked: !now.marketing && history.some((r) => r.purpose === "marketing"),
  };
}

/** The client's own answer. A "no" is saved too, so that nobody asks again. */
export async function savePreferences(db: DB, token: string, answer: { serviceUpdates: boolean; marketing: boolean }, now = new Date()) {
  return db.transaction(async (tx) => {
    const { c, org } = await byToken(tx, token);
    await lockOrg(tx, org.id);
    const [consent, history] = await Promise.all([consentFor(tx, org.id, [c.id]), consentHistory(tx, org.id, c.id)]);
    const before = consent.get(c.id)!;
    const wasAsked = (purpose: "service_updates" | "marketing") => history.some((r) => r.purpose === purpose);
    // The same rule as on every public form: a link can be passed on, so it never turns offers back on after a "no".
    if (answer.marketing && !before.marketing && wasAsked("marketing")) throw new StoreError("Offers were turned off earlier. Tell the shop if you want them again", 409);
    if (!wasAsked("service_updates") || before.service_updates !== answer.serviceUpdates) await recordConsent(tx, org.id, c.id, "service_updates", answer.serviceUpdates, "whatsapp", now);
    if (!wasAsked("marketing") || before.marketing !== answer.marketing) await recordConsent(tx, org.id, c.id, "marketing", answer.marketing, "whatsapp", now);
    // Answered on a phone, so the notice did arrive.
    if (!c.noticeOpenedAt) await tx.update(customers).set({ noticeOpenedAt: now }).where(and(eq(customers.orgId, org.id), eq(customers.id, c.id)));
    return { ok: true };
  });
}

import { beforeAll, describe, expect, it } from "vitest";
import { and, desc, eq } from "drizzle-orm";
import { DAY_MS, istDate, MINUTE_MS } from "@/domain";
import type { DB } from "../db/client";
import { createMemoryDb } from "../db/pglite";
import * as t from "../db/schema";
import { DEMO, seedDemo } from "../db/seed";
import {
  bookAppointment,
  bookingStatus,
  checkout,
  dashboard,
  floor,
  joinQueue,
  moveQueue,
  optOutByToken,
  publicReview,
  publicSalon,
  runNudges,
  sendOwnerSummary,
  slots,
  staffAddWalkIn,
  staffBook,
  submitReview,
  ticketStatus,
} from ".";

let db: DB;
let orgId: string;
let serviceId: string;
let stylistId: string;

beforeAll(async () => {
  db = await createMemoryDb();
  ({ orgId } = await seedDemo(db));
  const f = await floor(db, orgId);
  serviceId = f.services[0].id;
  stylistId = f.stylists[0].id;
}, 60_000);

const client = async (phone: string) => (await db.select().from(t.customers).where(and(eq(t.customers.orgId, orgId), eq(t.customers.phone, phone))))[0];
const channels = async (customerId: string) => (await db.select().from(t.consentRecords).where(eq(t.consentRecords.customerId, customerId))).map((r) => r.channel);
const join = (name: string, phone: string) => ({ name, phone, serviceId, consentServiceUpdates: true, consentMarketing: true });

describe("reviews", () => {
  const newReview = async () => {
    const c = await client("+919000010001") ?? (await db.insert(t.customers).values({ id: "review-client", orgId, phone: "+919000010001", name: "Asha Rao" }).returning())[0];
    const res = await checkout(db, orgId, { customerId: c.id, stylistId, serviceIds: [serviceId], method: "cash" });
    return res.reviewUrl.split("/r/")[1];
  };

  it("gives 1 star and 5 stars the same Google link and the same private comment", async () => {
    const [low, high] = [await newReview(), await newReview()];
    const a = await submitReview(db, low, 1, "Waited too long");
    const b = await submitReview(db, high, 5, "Lovely");
    expect(a.googleUrl).toMatch(/^https:/);
    expect(b).toEqual(a);
    expect((await publicReview(db, low)).googleUrl).toBe((await publicReview(db, high)).googleUrl);
    const rows = await db.select().from(t.reviews).where(eq(t.reviews.orgId, orgId)).orderBy(desc(t.reviews.requestedAt)).limit(2);
    expect(rows.map((r) => r.route)).toEqual([null, null]);
    const { feedback } = (await dashboard(db, orgId, 1)).reviews;
    expect(feedback.map((r) => [r.rating, r.comment])).toEqual(expect.arrayContaining([[1, "Waited too long"], [5, "Lovely"]]));
  });

  it("also shows the link on an old rating that was kept private", async () => {
    const token = await newReview();
    await db.update(t.reviews).set({ rating: 2, route: "private" }).where(eq(t.reviews.token, token));
    expect((await publicReview(db, token)).googleUrl).toMatch(/^https:/);
  });

  it("refuses a rating outside 1 to 5", async () => {
    await expect(submitReview(db, await newReview(), 6, "")).rejects.toMatchObject({ status: 400 });
  });
});

describe("consent record and saved name", () => {
  it("records who captured the consent", async () => {
    await staffAddWalkIn(db, orgId, join("Desk Client", "9000020001"));
    expect(await channels((await client("+919000020001")).id)).toEqual(["staff", "staff"]);

    const date = istDate(Date.now() + 2 * DAY_MS);
    const [startAt] = (await slots(db, DEMO.qrToken, serviceId, stylistId, date)).slots;
    await staffBook(db, orgId, { ...join("Phone Client", "9000020002"), stylistId, startAt });
    expect(await channels((await client("+919000020002")).id)).toEqual(["staff", "staff"]);

    await joinQueue(db, DEMO.qrToken, join("Self Client", "9000020003"));
    expect(await channels((await client("+919000020003")).id)).toEqual(["qr", "qr"]);
  });

  it("never lets a public form change or reveal a saved name", async () => {
    await db.insert(t.customers).values({ id: "saved-name", orgId, phone: "+919000020004", name: "Farida Sheikh" });
    const { ticketToken } = await joinQueue(db, DEMO.qrToken, join("Somebody Else", "9000020004"));
    expect((await client("+919000020004")).name).toBe("Farida Sheikh");
    expect(JSON.stringify(await ticketStatus(db, DEMO.qrToken, ticketToken))).not.toContain("Farida");

    const date = istDate(Date.now() + 3 * DAY_MS);
    const [startAt] = (await slots(db, DEMO.qrToken, serviceId, stylistId, date)).slots;
    const { bookingToken } = await bookAppointment(db, DEMO.qrToken, { ...join("Another Name", "9000020004"), stylistId, startAt });
    expect((await client("+919000020004")).name).toBe("Farida Sheikh");
    expect(JSON.stringify(await bookingStatus(db, DEMO.qrToken, bookingToken))).not.toContain("Farida");
  });

  it("never lets a public form turn offers back on after the client turned them off", async () => {
    const { ticketToken } = await joinQueue(db, DEMO.qrToken, join("Opted Out", "9000020005"));
    await optOutByToken(db, DEMO.qrToken, ticketToken);
    await db.update(t.queueEntries).set({ status: "left" }).where(eq(t.queueEntries.publicToken, ticketToken));
    const next = await joinQueue(db, DEMO.qrToken, join("Opted Out", "9000020005"));
    expect((await ticketStatus(db, DEMO.qrToken, next.ticketToken)).marketingOptIn).toBe(false);
    await staffAddWalkIn(db, orgId, join("Opted Out", "9000020005"));
    expect((await ticketStatus(db, DEMO.qrToken, next.ticketToken)).marketingOptIn).toBe(true);
  });

  it("still lets staff correct a name", async () => {
    await staffAddWalkIn(db, orgId, join("Farida Shaikh", "9000020004"));
    expect((await client("+919000020004")).name).toBe("Farida Shaikh");
  });
});

describe("waiting time", () => {
  it("hides the time, not the place, once a chair is stale", async () => {
    const { ticketToken } = await joinQueue(db, DEMO.qrToken, join("Waiting Client", "9000030001"));
    const f = await floor(db, orgId);
    const next = f.queue.find((q) => q.position === 1)!;
    await moveQueue(db, orgId, next.id, "in_chair", stylistId);
    const fresh = await ticketStatus(db, DEMO.qrToken, ticketToken);
    expect(fresh.etaMin).toBeGreaterThan(0);
    expect((await publicSalon(db, DEMO.qrToken)).queue.etaMin).toBeGreaterThan(0);

    const later = Date.now() + (Math.max(20, next.durationMin * 1.5) + 1) * MINUTE_MS;
    const stale = await ticketStatus(db, DEMO.qrToken, ticketToken, later);
    expect(stale).toMatchObject({ position: fresh.position, etaMin: null });
    expect((await publicSalon(db, DEMO.qrToken, later)).queue.etaMin).toBeNull();
  });

  it("does not say there is no wait when nobody queues behind a stale chair", async () => {
    await db.update(t.queueEntries).set({ status: "left" }).where(and(eq(t.queueEntries.orgId, orgId), eq(t.queueEntries.status, "waiting")));
    expect((await publicSalon(db, DEMO.qrToken)).queue).toEqual({ waiting: 0, etaMin: 0 });
    expect((await publicSalon(db, DEMO.qrToken, Date.now() + DAY_MS)).queue).toEqual({ waiting: 0, etaMin: null });
  });
});

describe("recovered revenue while messages are simulated", () => {
  const billNudgedClient = async () => {
    const nudges = await db.select().from(t.rebookNudges).where(eq(t.rebookNudges.orgId, orgId)).orderBy(desc(t.rebookNudges.sentAt));
    const open = nudges.find((n) => n.bookedVisitId === null)!;
    return checkout(db, orgId, { customerId: open.customerId, stylistId, serviceIds: [open.serviceId], method: "cash" });
  };

  it("is counted for the demo salon and labelled as demo data", async () => {
    await runNudges(db, orgId);
    const res = await billNudgedClient();
    expect(res.recoveredPaise).toBe(res.bill.total);
    expect(await dashboard(db, orgId)).toMatchObject({ isDemo: true });
    expect((await dashboard(db, orgId)).nudges.recoveredPaise).toBeGreaterThan(0);
    expect((await sendOwnerSummary(db, orgId)).body).toMatch(/Recovered by nudges \(30 days, demo data\)/);
  });

  it("is never counted for a real salon, not even from rows saved earlier", async () => {
    await db.update(t.orgs).set({ isDemo: false }).where(eq(t.orgs.id, orgId));
    expect((await billNudgedClient()).recoveredPaise).toBe(0);
    expect(await dashboard(db, orgId)).toMatchObject({ isDemo: false, nudges: { recoveredPaise: 0 } });
    expect((await sendOwnerSummary(db, orgId)).body).not.toMatch(/recovered/i);
  });
});

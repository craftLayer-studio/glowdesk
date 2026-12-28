import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import type { DB } from "../db/client";
import { createMemoryDb } from "../db/pglite";
import * as t from "../db/schema";
import { DEMO, seedDemo } from "../db/seed";
import { checkout, floor, moveQueue, previewCheckout, publicSalon, sellPlan, setClientConsent, settings, updateSettings, type SettingsInput } from ".";

const GSTIN = "27AAPFU0939F1ZV";

let db: DB;
let orgId: string;
let customerId: string;
let stylistId: string;
let cut: { id: string; pricePaise: number };

beforeAll(async () => {
  db = await createMemoryDb();
  ({ orgId } = await seedDemo(db));
  const f = await floor(db, orgId);
  stylistId = f.stylists[0].id;
  cut = f.services.find((s) => s.name === "Men's haircut")!;
  const [client] = await db.insert(t.customers).values({ id: "billing-client", orgId, phone: "+919000088888", name: "Test Client" }).returning();
  customerId = client.id;
  await setClientConsent(db, orgId, customerId, "service_updates", true);
}, 60_000);

const setOrg = (values: Partial<typeof t.orgs.$inferInsert>) => db.update(t.orgs).set(values).where(eq(t.orgs.id, orgId));
const bills = () => db.select().from(t.visits).where(eq(t.visits.orgId, orgId)).orderBy(t.visits.billNo);
const bill = (method: "cash" | "upi") => ({ customerId, stylistId, serviceIds: [cut.id], method });

describe("GST on a new bill", () => {
  it("adds no tax without a GSTIN, whatever percent the salon had saved before", async () => {
    await setOrg({ gstin: "", gstPercent: 18 });
    const before = await bills();
    const preview = await previewCheckout(db, orgId, bill("cash"));
    expect(preview).toMatchObject({ heading: "Bill", gstin: null });
    const res = await checkout(db, orgId, bill("cash"));
    expect(res).toMatchObject({ heading: "Bill", gstin: null });
    expect(res.bill).toMatchObject({ gst: 0, total: cut.pricePaise });
    const [msg] = await db.select().from(t.outbox).where(eq(t.outbox.customerId, customerId));
    expect(msg.body).toContain(`Bill #${res.billNo}: ₹300`);
    expect(msg.body).not.toMatch(/GST|Tax invoice/);
    expect((await publicSalon(db, DEMO.qrToken)).salon.gstPercent).toBe(0);
    // Old bills keep their stored numbers.
    expect((await bills()).slice(0, before.length)).toEqual(before);
  });

  it("treats a malformed saved GSTIN as not registered", async () => {
    await setOrg({ gstin: "23ABCDE1234F1Z5 (demo)", gstPercent: 18 });
    expect(await previewCheckout(db, orgId, bill("cash"))).toMatchObject({ heading: "Bill", gstin: null, bill: { gst: 0 } });
  });

  it("is a tax invoice at 5% with a valid GSTIN", async () => {
    await setOrg({ gstin: GSTIN, gstPercent: 18 });
    const res = await checkout(db, orgId, bill("cash"));
    expect(res).toMatchObject({ heading: "Tax invoice", gstin: GSTIN });
    expect(res.bill.gst).toBe(Math.round(cut.pricePaise * 0.05));
    expect(res.bill.total).toBe(cut.pricePaise + res.bill.gst);
    expect((await publicSalon(db, DEMO.qrToken)).salon.gstPercent).toBe(5);
  });
});

describe("GSTIN in settings", () => {
  const input = async (gstin: string): Promise<SettingsInput> => {
    const s = await settings(db, orgId);
    return { name: s.name, city: s.city, address: s.address, chairs: s.chairs, openMinute: s.openMinute, closeMinute: s.closeMinute, gstin, upiVpa: s.upiVpa, googleReviewUrl: s.googleReviewUrl, followUpOffer: s.followUpOffer };
  };
  it("refuses a wrong GSTIN and stores a right one in capitals", async () => {
    await expect(updateSettings(db, orgId, await input("27AAPFU0939F1ZW"))).rejects.toMatchObject({ status: 400 });
    await updateSettings(db, orgId, await input(` ${GSTIN.toLowerCase()} `));
    expect((await settings(db, orgId)).gstin).toBe(GSTIN);
    await updateSettings(db, orgId, await input(""));
    expect((await settings(db, orgId)).gstin).toBe("");
  });
});

describe("UPI is shown first and saved when received", () => {
  beforeEach(() => setOrg({ gstin: "", upiVpa: "salon@bank" }));

  it("shows a link for the exact amount without saving a bill", async () => {
    const before = (await bills()).length;
    const { bill: b, upiLink } = await previewCheckout(db, orgId, bill("upi"));
    expect(upiLink).toContain(`am=${(b.total / 100).toFixed(2)}`);
    expect(upiLink).toContain("pa=salon%40bank");
    expect((await previewCheckout(db, orgId, bill("cash"))).upiLink).toBeNull();
    expect(await bills()).toHaveLength(before);
  });

  it("gives no link when the salon has no UPI ID", async () => {
    await setOrg({ upiVpa: "" });
    expect((await previewCheckout(db, orgId, bill("upi"))).upiLink).toBeNull();
  });

  it("refuses to save until staff confirm the amount the server works out", async () => {
    const f = await floor(db, orgId);
    const next = f.queue.find((q) => q.position === 1)!;
    await moveQueue(db, orgId, next.id, "in_chair", stylistId);
    const input = { customerId: next.customerId, stylistId, serviceIds: [next.serviceId], method: "upi" as const, queueEntryId: next.id };
    const shown = (await previewCheckout(db, orgId, input)).bill.total;
    const before = (await bills()).length;

    await expect(checkout(db, orgId, input)).rejects.toMatchObject({ status: 409 });
    // The menu price changes while the client is paying.
    await db.update(t.services).set({ pricePaise: shown + 5_000 }).where(and(eq(t.services.orgId, orgId), eq(t.services.id, next.serviceId)));
    await expect(checkout(db, orgId, { ...input, receivedPaise: shown })).rejects.toMatchObject({ status: 409 });
    expect(await bills()).toHaveLength(before);
    expect((await floor(db, orgId)).queue.find((q) => q.id === next.id)?.status).toBe("in_chair");

    const res = await checkout(db, orgId, { ...input, receivedPaise: shown + 5_000 });
    expect(res.bill.total).toBe(shown + 5_000);
    expect(await bills()).toHaveLength(before + 1);
  });

  it("needs no payment when a package covers the whole bill", async () => {
    const [pack] = await db.select().from(t.packages).where(and(eq(t.packages.orgId, orgId), eq(t.packages.name, "Beard club (4 trims)")));
    await sellPlan(db, orgId, { customerId, kind: "package", planId: pack.id, method: "cash" });
    const input = { ...bill("upi"), serviceIds: [pack.serviceId] };
    expect(await previewCheckout(db, orgId, input)).toMatchObject({ upiLink: null, bill: { total: 0 } });
    expect((await checkout(db, orgId, { ...input, receivedPaise: 0 })).bill.total).toBe(0);
  });
});

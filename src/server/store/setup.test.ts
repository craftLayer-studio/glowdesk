import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { istDate, istDateTime, READY_MENU, SHOP_DEFAULTS, type ShopType } from "@/domain";
import type { DB } from "../db/client";
import { createMemoryDb } from "../db/pglite";
import * as t from "../db/schema";
import { bookAppointment, checkout, listPlans, runSetup, setupState, slots, updateSettings, type Actor, type SetupInput } from ".";
import { newId } from "./ids";
import { menuRows } from "@/components/setup/types";
import { createTestShop } from "./test-shop";

let db: DB;
let orgId: string;
let owner: Actor;
let n = 0;

beforeAll(async () => {
  db = await createMemoryDb();
});

/** A brand-new shop: an owner who can sign in, and nothing else. */
beforeEach(async () => {
  n += 1;
  orgId = newId();
  owner = { userId: newId(), role: "owner" };
  await db.insert(t.orgs).values({ id: orgId, name: "New shop", city: "", chairs: 1, openMinute: 600, closeMinute: 1200, qrToken: `setup-qr-${n}` });
  await db.insert(t.users).values({ id: owner.userId!, orgId, phone: `+9193000000${10 + n}`, name: "Owner", role: "owner" });
});

/** What the screen sends when the owner changes nothing. */
function defaults(shopType: ShopType, extra: Partial<SetupInput> = {}): SetupInput {
  const { openMinute, closeMinute, sharePercent } = SHOP_DEFAULTS[shopType];
  const menu = READY_MENU[shopType].flatMap((m) => (m.rupees === null ? [] : [{ name: m.name, category: m.category, gender: m.gender, durationMin: m.durationMin, cycleDays: m.cycleDays, pricePaise: m.rupees * 100 }]));
  return { name: "Raju Hair Cutting", city: "Dewas", shopType, openMinute, closeMinute, weeklyOffDay: null, menu, barbers: [{ name: "Raju", sharePercent }], withPlans: false, ...extra };
}

const servicesOf = (id: string) => db.select().from(t.services).where(eq(t.services.orgId, id));
const teamOf = (id: string) => db.select().from(t.stylists).where(eq(t.stylists.orgId, id));

describe("ready shop setup", () => {
  it("makes a barbershop with one barber ready for its first bill", async () => {
    expect((await setupState(db, orgId)).isDone).toBe(false);
    await runSetup(db, orgId, defaults("barbershop"), new Date(), owner);
    const [barber] = await teamOf(orgId);
    const cut = (await servicesOf(orgId)).find((s) => s.name === "Haircut")!;
    const customerId = newId();
    await db.insert(t.customers).values({ id: customerId, orgId, phone: "+919300000099", name: "First Client" });

    const bill = await checkout(db, orgId, { customerId, stylistId: barber.id, serviceIds: [cut.id], method: "cash" }, new Date(), owner);

    const [visit] = await db.select().from(t.visits).where(eq(t.visits.id, bill.visitId));
    expect(visit).toMatchObject({ billNo: 1, total: 18_000, gst: 0, commission: 9_000 });
    const [org] = await db.select().from(t.orgs).where(eq(t.orgs.id, orgId));
    expect(org).toMatchObject({ name: "Raju Hair Cutting", shopType: "barbershop", openMinute: 480, closeMinute: 1260, chairs: 1, duesLimitPaise: 50_000 });
    expect((await setupState(db, orgId)).isDone).toBe(true);
  });

  it("asks for a barber, a service and a price", async () => {
    const run = (extra: Partial<SetupInput>) => runSetup(db, orgId, defaults("barbershop", extra), new Date(), owner);
    await expect(run({ barbers: [] })).rejects.toThrow("Add at least one barber");
    await expect(run({ menu: [] })).rejects.toThrow("Keep at least one service");
    const massage = { ...READY_MENU.spa.find((m) => m.rupees === null)!, pricePaise: 0 };
    await expect(run({ menu: [massage] })).rejects.toThrow("Type a price for Body massage");
    await expect(run({ closeMinute: 400 })).rejects.toThrow("Closing time");
    expect(await servicesOf(orgId)).toHaveLength(0);
    expect(await teamOf(orgId)).toHaveLength(0);
  });

  it("can run again: new prices are saved, nothing is added twice and nothing is removed", async () => {
    await runSetup(db, orgId, defaults("barbershop"), new Date(), owner);
    await db.update(t.orgs).set({ duesLimitPaise: 70_000, chairs: 3 }).where(eq(t.orgs.id, orgId));
    const menu = defaults("barbershop").menu.slice(0, 1).map((m) => ({ ...m, name: "haircut", pricePaise: 20_000 }));

    const again = await runSetup(db, orgId, defaults("barbershop", { menu, barbers: [{ name: "raju", sharePercent: 10 }, { name: "Salim", sharePercent: 45 }] }), new Date(), owner);

    expect(again).toEqual({ servicesAdded: 0, barbersAdded: 1 });
    const services = await servicesOf(orgId);
    expect(services).toHaveLength(8);
    expect(services.find((s) => s.name === "Haircut")!.pricePaise).toBe(20_000);
    expect((await teamOf(orgId)).map((s) => [s.name, s.commissionValue]).sort()).toEqual([["Raju", 50], ["Salim", 45]]);
    const [org] = await db.select().from(t.orgs).where(eq(t.orgs.id, orgId));
    expect(org).toMatchObject({ duesLimitPaise: 70_000, chairs: 3 });
  });

  it("leaves the chairs and the dues limit of a shop that worked before setup existed", async () => {
    await runSetup(db, orgId, defaults("barbershop"), new Date(), owner);
    await db.update(t.orgs).set({ setupDoneAt: null, duesLimitPaise: 70_000, chairs: 3 }).where(eq(t.orgs.id, orgId));
    await runSetup(db, orgId, defaults("barbershop"), new Date(), owner);
    const [org] = await db.select().from(t.orgs).where(eq(t.orgs.id, orgId));
    expect(org).toMatchObject({ duesLimitPaise: 70_000, chairs: 3 });
    expect(org.setupDoneAt).not.toBeNull();
  });

  it("does not tick a service that the owner removed", async () => {
    await runSetup(db, orgId, defaults("barbershop"), new Date(), owner);
    await db.update(t.services).set({ active: false }).where(and(eq(t.services.orgId, orgId), eq(t.services.name, "Haircut")));
    const rows = menuRows("barbershop", await setupState(db, orgId));
    expect(rows.find((r) => r.name === "Haircut")!.isOn).toBe(false);
    expect(rows.filter((r) => r.isOn)).toHaveLength(7);
  });

  it("saves once when the button is tapped twice", async () => {
    const input = defaults("barbershop", { requestKey: "setup-tap" });
    await Promise.all([runSetup(db, orgId, input, new Date(), owner), runSetup(db, orgId, input, new Date(), owner)]);
    expect(await servicesOf(orgId)).toHaveLength(8);
    expect(await teamOf(orgId)).toHaveLength(1);
  });

  it("adds the ready plans only when asked, priced from the owner's own menu", async () => {
    await runSetup(db, orgId, defaults("unisex"), new Date(), owner);
    expect((await listPlans(db, orgId)).packages).toHaveLength(0);
    const menu = defaults("unisex").menu.map((m) => (m.name === "Hair spa" ? { ...m, pricePaise: 100_000 } : m));
    await runSetup(db, orgId, defaults("unisex", { menu, withPlans: true }), new Date(), owner);
    await runSetup(db, orgId, defaults("unisex", { menu, withPlans: true }), new Date(), owner);
    const plans = await listPlans(db, orgId);
    expect(plans.packages.map((p) => [p.sessions, p.pricePaise, p.validityDays])).toEqual([[6, 500_000, 180]]);
    expect(plans.memberships.map((m) => [m.pricePaise, m.walletCreditPaise])).toEqual([[500_000, 550_000]]);
  });

  it("is for the owner only and never touches another shop", async () => {
    const other = await createTestShop(db, 9);
    await expect(runSetup(db, orgId, defaults("barbershop"), new Date(), { userId: null, role: "staff" })).rejects.toThrow("Only the owner");
    await runSetup(db, orgId, defaults("barbershop"), new Date(), owner);
    expect((await servicesOf(other.orgId)).map((s) => s.pricePaise).sort()).toEqual([20_000, 30_000]);
    expect(await teamOf(other.orgId)).toHaveLength(2);
    expect((await setupState(db, other.orgId)).menu).toHaveLength(2);
  });
});

describe("weekly day off", () => {
  it("can be changed in Settings, and an unknown day is refused", async () => {
    const save = (weeklyOffDay: number | null) => updateSettings(db, orgId, { name: "New shop", city: "Dewas", address: "", chairs: 1, openMinute: 600, closeMinute: 1200, gstin: "", upiVpa: "", googleReviewUrl: "", followUpOffer: "", weeklyOffDay });
    await save(0);
    expect((await setupState(db, orgId)).weeklyOffDay).toBe(0);
    await expect(save(7)).rejects.toThrow("weekly day off");
    await save(null);
    expect((await setupState(db, orgId)).weeklyOffDay).toBeNull();
  });

  it("offers no times and takes no booking on that day", async () => {
    await runSetup(db, orgId, defaults("barbershop", { weeklyOffDay: 2 }), new Date(), owner);
    const [barber] = await teamOf(orgId);
    const [service] = await servicesOf(orgId);
    // Monday 4 January 2027, 9 am. The next day is a Tuesday.
    const now = new Date(istDateTime("2027-01-04", 540));
    const times = (date: string) => slots(db, `setup-qr-${n}`, service.id, barber.id, date, now.getTime());

    expect(await times("2027-01-05")).toEqual({ slots: [], closedOn: "Tuesday" });
    expect((await times("2027-01-06")).slots.length).toBeGreaterThan(0);

    const book = (date: string) => bookAppointment(db, `setup-qr-${n}`, { name: "Neha", phone: "9300000055", serviceId: service.id, stylistId: barber.id, startAt: istDateTime(date, 660), consentServiceUpdates: true, consentMarketing: false }, now);
    await expect(book("2027-01-05")).rejects.toThrow("We are closed on Tuesday");
    await book("2027-01-06");
    const [booked] = await db.select().from(t.appointments).where(eq(t.appointments.orgId, orgId));
    expect(istDate(booked.startAt.getTime())).toBe("2027-01-06");
  });
});

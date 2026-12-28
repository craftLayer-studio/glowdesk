import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { DB } from "../db/client";
import { createMemoryDb } from "../db/pglite";
import * as t from "../db/schema";
import {
  addMoneyOut,
  cancelMoneyOut,
  checkout,
  closeDay,
  closesCsv,
  openDay,
  pastCloses,
  payDues,
  reopenDay,
  sellPlan,
  settleAwaiting,
  voidBill,
  type CheckoutInput,
  type CloseInput,
} from ".";
import { createTestShop, type TestShop } from "./test-shop";

let db: DB;
let shop: TestShop;
let other: TestShop;
let n = 0;

beforeAll(async () => {
  db = await createMemoryDb();
});
beforeEach(async () => {
  shop = await createTestShop(db, ++n);
  other = await createTestShop(db, ++n);
});

const bill = (extra: Partial<CheckoutInput> = {}, at?: Date) => checkout(db, shop.orgId, { customerId: shop.client, stylistId: shop.barber, serviceIds: [shop.cut], method: "cash", ...extra }, at, shop.staffActor);
const day = (actor = shop.staffActor, at?: Date) => openDay(db, shop.orgId, at, actor);
const expense = (amountPaise: number, note = "Blades") => addMoneyOut(db, shop.orgId, { kind: "expense", type: "supplies", amountPaise, method: "cash", note }, undefined, shop.staffActor);

/** Close with the figures the screen would show. `missing`: how much less cash is in the drawer. */
async function close(extra: Partial<CloseInput> & { missing?: number } = {}, actor = shop.staffActor, at?: Date) {
  const { missing = 0, openingFloat = 50_000, ...rest } = extra;
  const d = await day(actor, at);
  const expected = (d.openingFloat ?? openingFloat) + d.cashChange;
  return closeDay(db, shop.orgId, { from: d.from, openingFloat, expectedPaise: expected, countedPaise: expected - missing, leftPaise: Math.min(50_000, expected - missing), note: "", ...rest }, at, actor);
}

describe("expected cash", () => {
  it("is ₹2,550 for a ₹500 float, ₹3,200 of cash bills, a ₹150 expense and a ₹1,000 advance", async () => {
    await db.update(t.services).set({ pricePaise: 160_000 }).where(eq(t.services.id, shop.cut));
    await bill();
    await bill();
    await bill({ method: "upi", receivedPaise: 160_000 });
    await expense(15_000);
    await addMoneyOut(db, shop.orgId, { kind: "advance", stylistId: shop.barber, amountPaise: 100_000, method: "cash", note: "" }, undefined, shop.ownerActor);
    expect((await close()).expected).toBe(255_000);
  });

  it("includes a package sold for cash and dues paid in cash", async () => {
    await db.insert(t.packages).values({ id: `pack-${n}`, orgId: shop.orgId, name: "Pass", serviceId: shop.cut, sessions: 4, pricePaise: 90_000, validityDays: 90 });
    await sellPlan(db, shop.orgId, { customerId: shop.client, kind: "package", planId: `pack-${n}`, method: "cash" });
    await bill({ serviceIds: [shop.shave], payments: [], duePaise: 20_000 });
    await payDues(db, shop.orgId, shop.client, { amountPaise: 5_000, method: "cash" });
    const { totals, cashChange } = await day();
    expect(cashChange).toBe(95_000);
    expect(totals.cash).toMatchObject({ planSales: 90_000, dues: 5_000, bills: 0 });
    expect(totals.dues).toEqual({ given: 20_000, collected: 5_000, writtenOff: 0 });
  });

  it("takes cash off again for a bill that was cancelled, also when it was paid before the last close", async () => {
    const first = await bill();
    await voidBill(db, shop.orgId, (await bill()).visitId, "Wrong client", undefined, shop.ownerActor);
    const d = await day();
    expect(d.cashChange).toBe(30_000);
    expect(d.totals.cash).toMatchObject({ bills: 60_000, givenBack: 30_000 });
    expect(d.totals.cancelled).toEqual({ count: 1, totalPaise: 30_000 });
    expect(d.totals.bills).toEqual({ count: 1, totalPaise: 30_000 });
    await close();
    await voidBill(db, shop.orgId, first.visitId, "Client came back", undefined, shop.ownerActor);
    expect((await day()).cashChange).toBe(-30_000);
  });

  it("leaves out UPI money that nobody confirmed, until somebody takes it in cash", async () => {
    const b = await bill({ method: "upi", awaitUpi: true });
    expect(await day()).toMatchObject({ cashChange: 0, totals: { received: { upi: 0 }, waiting: { count: 1, totalPaise: 30_000 } } });
    await settleAwaiting(db, shop.orgId, b.visitId, { how: "cash" }, undefined, shop.staffActor);
    expect(await day()).toMatchObject({ cashChange: 30_000, totals: { received: { upi: 0, cash: 30_000 }, waiting: { count: 0 } } });
  });

  it("counts bills and sales saved before payments were stored", async () => {
    const at = new Date();
    const old = { orgId: shop.orgId, customerId: shop.client, stylistId: shop.barber, subtotal: 30_000, discount: 0, taxable: 30_000, gst: 0, total: 30_000, commission: 0, serviceMinutes: 25, createdAt: at };
    await db.insert(t.visits).values([{ ...old, id: `old-1-${n}`, paymentMethod: "cash", billNo: 1 }, { ...old, id: `old-2-${n}`, paymentMethod: "upi", billNo: 2 }]);
    expect(await day(shop.staffActor, new Date(at.getTime() + 1000))).toMatchObject({ cashChange: 30_000, totals: { bills: { count: 2, totalPaise: 60_000 }, received: { upi: 30_000 } } });
    await voidBill(db, shop.orgId, `old-1-${n}`, "Billed twice", new Date(at.getTime() + 2000), shop.ownerActor);
    expect((await day(shop.staffActor, new Date(at.getTime() + 3000))).cashChange).toBe(0);
  });
});

describe("closing", () => {
  it("puts a bill made after the close in the next one, and starts it with the cash that was left", async () => {
    await bill();
    const first = await close();
    expect(first).toMatchObject({ expected: 80_000, difference: 0, takenOut: 30_000 });
    await bill();
    const next = await day();
    expect(next).toMatchObject({ openingFloat: 50_000, cashChange: 30_000, totals: { bills: { count: 1 } } });
    // A typed float is ignored now: the last count decides.
    expect((await close({ openingFloat: 0 })).expected).toBe(80_000);
  });

  it("never loses a payment that waited behind the close", async () => {
    const before = new Date();
    await bill();
    await close({}, shop.staffActor, new Date(before.getTime() + 5000));
    // This bill was asked for before the close, but is saved after it.
    await bill({}, new Date(before.getTime() + 1000));
    expect((await day(shop.staffActor, new Date(before.getTime() + 6000))).cashChange).toBe(30_000);
  });

  it("refuses ₹150 short without a note, and accepts it with one or up to ₹100 without", async () => {
    await expect(close({ missing: 15_000 })).rejects.toMatchObject({ status: 400, message: "₹150 is missing. Write why, because it is more than ₹100" });
    expect(await pastCloses(db, shop.orgId)).toHaveLength(0);
    expect((await close({ missing: 15_000, note: "Paid the tea boy" })).difference).toBe(-15_000);
    expect((await close({ missing: 10_000 })).difference).toBe(-10_000);
  });

  it("refuses when money came in after the screen was loaded, and when more is left than was counted", async () => {
    const d = await day();
    await bill();
    await expect(closeDay(db, shop.orgId, { from: d.from, openingFloat: 0, expectedPaise: 0, countedPaise: 0, leftPaise: 0, note: "" })).rejects.toMatchObject({ status: 409 });
    await expect(close({ leftPaise: 999_999 })).rejects.toMatchObject({ status: 400 });
    await expect(closeDay(db, shop.orgId, { from: d.from, expectedPaise: 30_000, countedPaise: 30_000, leftPaise: 0, note: "" })).rejects.toThrow("this morning");
  });

  it("closes once when two people tap at the same time", async () => {
    await bill();
    const both = await Promise.allSettled([close(), close({}, shop.ownerActor)]);
    expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(both.find((r) => r.status === "rejected")).toMatchObject({ reason: { status: 409 } });
    const same = await Promise.all([close({ requestKey: "k1" }), close({ requestKey: "k1" })]);
    expect(same[0]).toEqual(same[1]);
    expect(await pastCloses(db, shop.orgId)).toHaveLength(2);
  });

  it("adds up over several closes while bills keep coming", async () => {
    await Promise.all([bill(), bill(), close(), bill(), bill()].map((p) => p.catch(() => null)));
    await close();
    const closes = await pastCloses(db, shop.orgId);
    expect(closes.reduce((s, c) => s + c.totals.cash.bills, 0)).toBe(120_000);
  });
});

describe("opening a close again", () => {
  it("is for the owner, with a reason, and only for the latest one", async () => {
    await bill();
    const first = await close();
    await bill();
    const second = await close();
    await expect(reopenDay(db, shop.orgId, second.id, "Forgot a bill", undefined, shop.staffActor)).rejects.toMatchObject({ status: 403 });
    await expect(reopenDay(db, shop.orgId, first.id, "Forgot a bill", undefined, shop.ownerActor)).rejects.toMatchObject({ status: 409 });
    await expect(reopenDay(db, shop.orgId, second.id, " ", undefined, shop.ownerActor)).rejects.toMatchObject({ status: 400 });
    await reopenDay(db, shop.orgId, second.id, "Forgot a bill", undefined, shop.ownerActor);
    await expense(5_000);
    expect(await day()).toMatchObject({ openingFloat: 50_000, cashChange: 25_000 });
    expect((await pastCloses(db, shop.orgId))[0]).toMatchObject({ reopenReason: "Forgot a bill", isLatest: false, shareLink: null });
  });

  it("covers the whole day again when the very first close is opened again later", async () => {
    const yesterday = new Date(Date.now() - 86_400_000);
    await bill({}, yesterday);
    const first = await close({}, shop.staffActor, new Date(yesterday.getTime() + 1000));
    await reopenDay(db, shop.orgId, first.id, "Counted wrong", undefined, shop.ownerActor);
    expect(await day()).toMatchObject({ openingFloat: null, cashChange: 30_000 });
  });
});

describe("money out", () => {
  it("needs an amount, a type and a note, and saves one entry for two taps", async () => {
    await expect(expense(0)).rejects.toMatchObject({ status: 400 });
    await expect(expense(1_000, " ")).rejects.toMatchObject({ status: 400 });
    await expect(addMoneyOut(db, shop.orgId, { kind: "expense", amountPaise: 1_000, method: "cash", note: "Blades" })).rejects.toMatchObject({ status: 400 });
    await expect(addMoneyOut(db, shop.orgId, { kind: "advance", amountPaise: 1_000, method: "cash", note: "" })).rejects.toMatchObject({ status: 400 });
    const input = { kind: "expense" as const, type: "tea" as const, amountPaise: 4_000, method: "cash" as const, note: "Tea", requestKey: "tea-1" };
    await Promise.all([1, 2, 3].map(() => addMoneyOut(db, shop.orgId, input, undefined, shop.staffActor)));
    expect((await day()).cashChange).toBe(-4_000);
  });

  it("is corrected with a second entry: by staff for their own of today, by the owner for any", async () => {
    const mine = await expense(150_000);
    await cancelMoneyOut(db, shop.orgId, mine.id, "Typed a zero too much", undefined, shop.staffActor);
    await expect(cancelMoneyOut(db, shop.orgId, mine.id, "Again", undefined, shop.staffActor)).rejects.toMatchObject({ status: 409 });
    const d = await day();
    expect(d.cashChange).toBe(0);
    expect(d.moneyOut.map((m) => m.amount).sort((a, b) => a - b)).toEqual([-150_000, 150_000]);
    const old = await expense(2_000);
    await close();
    await expect(cancelMoneyOut(db, shop.orgId, old.id, "Too late", undefined, shop.staffActor)).rejects.toMatchObject({ status: 403 });
    await cancelMoneyOut(db, shop.orgId, old.id, "Shop paid by card", undefined, shop.ownerActor);
    expect((await day()).cashChange).toBe(2_000);
  });

  it("hands over UPI tips once and takes them out of the drawer", async () => {
    await bill({ method: "upi", tip: { paise: 5_000, method: "upi" }, receivedPaise: 35_000 });
    await bill({ tip: { paise: 2_000, method: "cash" } });
    expect(await day()).toMatchObject({ cashChange: 30_000, totals: { tips: { upi: 5_000, card: 0 } }, tipsToHandOver: [{ stylistId: shop.barber, amountPaise: 5_000 }] });
    const tip = { kind: "tip" as const, stylistId: shop.barber, amountPaise: 5_000, method: "cash" as const, note: "" };
    const both = await Promise.allSettled([addMoneyOut(db, shop.orgId, tip), addMoneyOut(db, shop.orgId, tip)]);
    expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(await day()).toMatchObject({ cashChange: 25_000, tipsToHandOver: [] });
  });

  it("gives a UPI tip back with the cancelled bill", async () => {
    const b = await bill({ method: "upi", tip: { paise: 5_000, method: "upi" }, receivedPaise: 35_000 });
    expect((await voidBill(db, shop.orgId, b.visitId, "Wrong bill", undefined, shop.ownerActor)).giveBack.upi).toBe(35_000);
    expect(await day()).toMatchObject({ totals: { tips: { upi: 0 } }, tipsToHandOver: [] });
  });
});

describe("the list of closes", () => {
  it("has a WhatsApp text for the owner and a CSV that a sheet can add up", async () => {
    await bill();
    await close({ missing: 15_000, note: "=SUM(A1)" });
    const [c] = await pastCloses(db, shop.orgId);
    expect(c).toMatchObject({ closedByName: "Desk", isLatest: true, difference: -15_000 });
    expect(decodeURIComponent(c.shareLink!)).toContain("expected ₹800, counted ₹650. ₹150 is missing.");
    const [header, row] = (await closesCsv(db, shop.orgId)).trim().split("\r\n").map((l) => l.split(","));
    expect(row[header.indexOf("Expected cash")]).toBe("800");
    expect(row[header.indexOf("Difference")]).toBe("-150");
    expect(row[header.indexOf("Note")]).toBe("'=SUM(A1)");
    expect((await closesCsv(db, other.orgId)).trim().split("\r\n")).toHaveLength(1);
  });
});

describe("another business", () => {
  it("cannot see, close, reopen or correct anything of this shop", async () => {
    await bill();
    const entry = await expense(3_000);
    const closed = await close();
    expect(await openDay(db, other.orgId, undefined, other.ownerActor)).toMatchObject({ cashChange: 0, moneyOut: [], totals: { bills: { count: 0 }, barbers: [] } });
    expect(await pastCloses(db, other.orgId)).toHaveLength(0);
    await expect(reopenDay(db, other.orgId, closed.id, "Not mine", undefined, other.ownerActor)).rejects.toMatchObject({ status: 404 });
    await expect(cancelMoneyOut(db, other.orgId, entry.id, "Not mine", undefined, other.ownerActor)).rejects.toMatchObject({ status: 404 });
    await expect(addMoneyOut(db, other.orgId, { kind: "advance", stylistId: shop.barber, amountPaise: 100, method: "cash", note: "" }, undefined, other.ownerActor)).rejects.toMatchObject({ status: 404 });
  });
});

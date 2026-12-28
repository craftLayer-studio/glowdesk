import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { DAY_MS } from "@/domain";
import type { DB } from "../db/client";
import { createMemoryDb } from "../db/pglite";
import * as t from "../db/schema";
import {
  awaitingBills,
  cancelDuePayment,
  cancelSale,
  checkout,
  clientDetail,
  clientList,
  dashboard,
  dueList,
  giveBackCredit,
  openDay,
  payDues,
  previewCheckout,
  sellPlan,
  settleAwaiting,
  voidBill,
  writeOffDues,
  type CheckoutInput,
} from ".";
import { createTestShop, type TestShop } from "./test-shop";

let db: DB;
let shop: TestShop;
let other: TestShop;
let n = 0;

beforeAll(async () => {
  db = await createMemoryDb();
});

/** Two fresh shops per test. Nothing runs inside an outer transaction, so the row locks are real. */
beforeEach(async () => {
  shop = await createTestShop(db, ++n);
  other = await createTestShop(db, ++n);
});

/** Haircut ₹300 and shave ₹200: a ₹500 bill. */
const bill500 = (extra: Partial<CheckoutInput> = {}): CheckoutInput => ({ customerId: shop.client, stylistId: shop.barber, serviceIds: [shop.cut, shop.shave], method: "cash", ...extra });
const paymentsOf = (visitId: string) => db.select().from(t.payments).where(eq(t.payments.visitId, visitId)).orderBy(t.payments.amount);
const billsOf = (orgId: string) => db.select().from(t.visits).where(eq(t.visits.orgId, orgId)).orderBy(t.visits.billNo);
const save = (extra: Partial<CheckoutInput> = {}, actor = shop.staffActor) => checkout(db, shop.orgId, bill500(extra), new Date(), actor);
const owes = async () => (await clientDetail(db, shop.orgId, shop.client)).dues.owes;
const revenue = async () => (await dashboard(db, shop.orgId, 1)).revenue;

async function sellFacials(sessions = 1) {
  const packageId = `pack-${n}`;
  await db.insert(t.packages).values({ id: packageId, orgId: shop.orgId, name: "Haircut pass", serviceId: shop.cut, sessions, pricePaise: 25_000, validityDays: 90 });
  return sellPlan(db, shop.orgId, { customerId: shop.client, kind: "package", planId: packageId, stylistId: shop.barber, method: "cash" });
}
async function sellWallet(creditPaise: number) {
  const planId = `plan-${n}`;
  await db.insert(t.membershipPlans).values({ id: planId, orgId: shop.orgId, name: "Gold", pricePaise: 50_000, walletCreditPaise: creditPaise, discountPercent: 0, validityDays: 365 });
  return sellPlan(db, shop.orgId, { customerId: shop.client, kind: "membership", planId, method: "card" });
}
const sessionsLeft = async (id: string) => (await db.select().from(t.customerPackages).where(eq(t.customerPackages.id, id)))[0].sessionsLeft;
const wallet = async (id: string) => (await db.select().from(t.memberships).where(eq(t.memberships.id, id)))[0].walletBalancePaise;

describe("split payment", () => {
  it("stores ₹500 as ₹200 cash and ₹300 UPI in two payments", async () => {
    const res = await save({ payments: [{ method: "cash", amountPaise: 20_000 }, { method: "upi", amountPaise: 30_000, upiRefLast4: "4821" }], receivedPaise: 30_000 });
    const rows = await paymentsOf(res.visitId);
    expect(rows.map((p) => [p.method, p.amount, p.upiRefLast4])).toEqual([["cash", 20_000, ""], ["upi", 30_000, "4821"]]);
    expect(rows.reduce((s, p) => s + p.amount, 0)).toBe(50_000);
    expect(rows.every((p) => p.receivedAt !== null && p.receivedBy === shop.staff)).toBe(true);
    expect((await billsOf(shop.orgId))[0]).toMatchObject({ status: "paid", paymentMethod: "upi", createdBy: shop.staff });
  });

  it("saves nothing when the parts do not add up", async () => {
    await expect(save({ payments: [{ method: "cash", amountPaise: 20_000 }] })).rejects.toMatchObject({ status: 400, message: "The payments add up to ₹200, but the bill is ₹500" });
    expect(await billsOf(shop.orgId)).toHaveLength(0);
  });

  it("refuses a bill whose price changed after the screen showed it", async () => {
    await db.update(t.services).set({ pricePaise: 35_000 }).where(eq(t.services.id, shop.cut));
    await expect(save({ expectedTotalPaise: 50_000 })).rejects.toMatchObject({ status: 409 });
    expect(await billsOf(shop.orgId)).toHaveLength(0);
  });

  it("lets the wallet pay a part of the bill", async () => {
    const { id } = await sellWallet(20_000);
    const preview = await previewCheckout(db, shop.orgId, bill500());
    expect(preview.wallet).toEqual({ name: "Gold", balancePaise: 20_000 });
    await expect(save({ method: "wallet" })).rejects.toMatchObject({ status: 400, message: expect.stringContaining("only ₹200") });
    await save({ payments: [{ method: "wallet", amountPaise: 20_000 }, { method: "cash", amountPaise: 30_000 }] });
    expect(await wallet(id)).toBe(0);
  });
});

describe("dues", () => {
  it("leaves a due of ₹200 and clears it with a later ₹200", async () => {
    await save({ duePaise: 20_000 });
    expect(await owes()).toBe(20_000);
    expect((await clientList(db, shop.orgId))[0].owes).toBe(20_000);
    expect((await dashboard(db, shop.orgId)).dues).toEqual({ clients: 1, totalPaise: 20_000 });
    await expect(payDues(db, shop.orgId, shop.client, { amountPaise: 20_001, method: "cash" })).rejects.toMatchObject({ status: 409 });
    await expect(payDues(db, shop.orgId, shop.client, { amountPaise: 20_000, method: "upi" })).rejects.toMatchObject({ status: 409 });
    expect((await payDues(db, shop.orgId, shop.client, { amountPaise: 20_000, method: "upi", receivedPaise: 20_000 })).owes).toBe(0);
    expect(await owes()).toBe(0);
  });

  it("clears the oldest due first", async () => {
    await checkout(db, shop.orgId, bill500({ duePaise: 20_000 }), new Date(Date.now() - DAY_MS));
    await save({ duePaise: 30_000 });
    await payDues(db, shop.orgId, shop.client, { amountPaise: 25_000, method: "cash" });
    expect((await clientDetail(db, shop.orgId, shop.client)).dues.open.map((d) => [d.billNo, d.left])).toEqual([[2, 25_000]]);
  });

  it("refuses dues for a client without a phone", async () => {
    await db.update(t.customers).set({ phone: `none:${shop.client}` }).where(eq(t.customers.id, shop.client));
    expect((await previewCheckout(db, shop.orgId, bill500())).dues.canOwe).toBe(false);
    await expect(save({ duePaise: 20_000 })).rejects.toMatchObject({ status: 400, message: expect.stringContaining("no phone number") });
    expect(await billsOf(shop.orgId)).toHaveLength(0);
  });

  it("stops at the shop's limit; the owner can go over it with a confirm", async () => {
    await db.update(t.orgs).set({ duesLimitPaise: 30_000 }).where(eq(t.orgs.id, shop.orgId));
    await save({ duePaise: 20_000 });
    await expect(save({ duePaise: 20_000, allowOverLimit: true })).rejects.toMatchObject({ status: 403 });
    await expect(save({ duePaise: 20_000 }, shop.ownerActor)).rejects.toMatchObject({ status: 409 });
    await save({ duePaise: 20_000, allowOverLimit: true }, shop.ownerActor);
    expect(await owes()).toBe(40_000);
  });

  it("lets only the owner write off a due, with a reason", async () => {
    await save({ duePaise: 20_000 });
    await expect(writeOffDues(db, shop.orgId, shop.client, { amountPaise: 20_000, reason: "Moved away" }, new Date(), shop.staffActor)).rejects.toMatchObject({ status: 403 });
    await expect(writeOffDues(db, shop.orgId, shop.client, { amountPaise: 20_000, reason: " " }, new Date(), shop.ownerActor)).rejects.toMatchObject({ status: 400 });
    await writeOffDues(db, shop.orgId, shop.client, { amountPaise: 20_000, reason: "Moved away" }, new Date(), shop.ownerActor);
    expect(await owes()).toBe(0);
    expect(await db.select().from(t.payments).where(and(eq(t.payments.orgId, shop.orgId), eq(t.payments.kind, "due")))).toHaveLength(0);
  });

  it("puts the due back when a due payment was a mistake", async () => {
    await save({ duePaise: 20_000 });
    const { paymentId } = await payDues(db, shop.orgId, shop.client, { amountPaise: 20_000, method: "cash" });
    await cancelDuePayment(db, shop.orgId, paymentId, "Typed for the wrong client", new Date(), shop.ownerActor);
    await expect(cancelDuePayment(db, shop.orgId, paymentId, "Again", new Date(), shop.ownerActor)).rejects.toMatchObject({ status: 409 });
    expect(await owes()).toBe(20_000);
  });
});

describe("cancel a bill", () => {
  it("gives back the package session and the wallet money and keeps the bill number", async () => {
    const pack = await sellFacials(4);
    const card = await sellWallet(20_000);
    const res = await save({ method: "wallet" });
    expect(res.sessions).toMatchObject([{ name: "Haircut pass", sessions: 4, leftBefore: 4, leftAfter: 3 }]);
    expect([await sessionsLeft(pack.id), await wallet(card.id)]).toEqual([3, 0]);

    await expect(voidBill(db, shop.orgId, res.visitId, "Wrong client", new Date(), shop.staffActor)).rejects.toMatchObject({ status: 403 });
    await expect(voidBill(db, shop.orgId, res.visitId, "", new Date(), shop.ownerActor)).rejects.toMatchObject({ status: 400 });
    const back = await voidBill(db, shop.orgId, res.visitId, "Wrong client", new Date(), shop.ownerActor);
    expect(back).toMatchObject({ billNo: 1, sessionsReturned: 1, giveBack: { cash: 0, upi: 0, card: 0 } });
    expect([await sessionsLeft(pack.id), await wallet(card.id)]).toEqual([4, 20_000]);
    expect(await billsOf(shop.orgId)).toMatchObject([{ billNo: 1, status: "void", voidReason: "Wrong client", voidedBy: shop.owner, total: 20_000 }]);
    expect(await revenue()).toBe(0);
    expect((await dashboard(db, shop.orgId, 1)).byStylist.every((s) => s.serviceCommission === 0)).toBe(true);
    // The number is never used again.
    expect((await save()).billNo).toBe(2);
  });

  it("takes back cash, UPI and the due, and says what to hand back", async () => {
    const res = await save({ payments: [{ method: "cash", amountPaise: 10_000 }, { method: "upi", amountPaise: 20_000 }], receivedPaise: 20_000, duePaise: 20_000 });
    const back = await voidBill(db, shop.orgId, res.visitId, "Billed twice", new Date(), shop.ownerActor);
    expect(back).toMatchObject({ giveBack: { cash: 10_000, upi: 20_000, card: 0 }, duePaise: 20_000 });
    expect(await owes()).toBe(0);
    expect((await paymentsOf(res.visitId)).every((p) => p.voidedAt !== null)).toBe(true);
    expect((await dueList(db, shop.orgId, Date.now(), 60)).length).toBe(0);
  });

  it("shows money the shop owes when the due was already paid, and lets the owner hand it back", async () => {
    const res = await save({ duePaise: 20_000 });
    await payDues(db, shop.orgId, shop.client, { amountPaise: 20_000, method: "cash" });
    await voidBill(db, shop.orgId, res.visitId, "Wrong bill", new Date(), shop.ownerActor);
    expect(await owes()).toBe(-20_000);
    await giveBackCredit(db, shop.orgId, shop.client, { method: "cash" }, new Date(), shop.ownerActor);
    expect(await owes()).toBe(0);
    await expect(giveBackCredit(db, shop.orgId, shop.client, { method: "cash" }, new Date(), shop.ownerActor)).rejects.toMatchObject({ status: 409 });
  });

  it("also cancels a bill that was saved before payments were stored", async () => {
    const at = new Date(Date.now() - 3 * DAY_MS);
    await db.insert(t.visits).values({ id: `old-${n}`, orgId: shop.orgId, customerId: shop.client, stylistId: shop.barber, subtotal: 30_000, discount: 0, taxable: 30_000, gst: 0, total: 30_000, commission: 0, serviceMinutes: 25, paymentMethod: "upi", billNo: 1, createdAt: at });
    expect((await clientDetail(db, shop.orgId, shop.client)).visits[0]).toMatchObject({ status: "paid", duePaise: 0, payments: [{ method: "upi", amountPaise: 30_000 }] });
    const back = await voidBill(db, shop.orgId, `old-${n}`, "Old mistake", new Date(), shop.ownerActor);
    expect(back.giveBack).toEqual({ cash: 0, upi: 30_000, card: 0 });
    expect(await paymentsOf(`old-${n}`)).toMatchObject([{ method: "upi", amount: 30_000, receivedAt: at }]);
  });

  it("cancels an unused package sale, but not one that was used", async () => {
    const pack = await sellFacials(2);
    const res = await save({});
    await expect(cancelSale(db, shop.orgId, "package", pack.id, "Wrong package", new Date(), shop.ownerActor)).rejects.toMatchObject({ status: 409 });
    await voidBill(db, shop.orgId, res.visitId, "Wrong package", new Date(), shop.ownerActor);
    await expect(cancelSale(db, shop.orgId, "package", pack.id, "Wrong package", new Date(), shop.staffActor)).rejects.toMatchObject({ status: 403 });
    expect(await cancelSale(db, shop.orgId, "package", pack.id, "Wrong package", new Date(), shop.ownerActor)).toEqual({ giveBackPaise: 25_000, method: "cash" });
    expect((await clientDetail(db, shop.orgId, shop.client)).packages).toEqual([]);
    expect((await dashboard(db, shop.orgId, 1)).planSales).toBe(0);
    expect((await previewCheckout(db, shop.orgId, bill500())).bill.total).toBe(50_000);
  });
});

describe("cancel a bill with a write-off", () => {
  it("does not make the shop owe money that the client never paid", async () => {
    const { visitId } = await save({ payments: [], duePaise: 50_000 });
    await payDues(db, shop.orgId, shop.client, { amountPaise: 20_000, method: "cash" });
    await writeOffDues(db, shop.orgId, shop.client, { amountPaise: 30_000, reason: "Moved away" }, new Date(), shop.ownerActor);
    await voidBill(db, shop.orgId, visitId, "Wrong client", new Date(), shop.ownerActor);
    // ₹200 came in and goes back. The ₹300 that the owner gave up never came in.
    expect(await owes()).toBe(-20_000);
  });

  it("lets the owner cancel a give-back that was typed wrong", async () => {
    const { visitId } = await save({ payments: [], duePaise: 50_000 });
    await payDues(db, shop.orgId, shop.client, { amountPaise: 50_000, method: "cash" });
    await voidBill(db, shop.orgId, visitId, "Wrong client", new Date(), shop.ownerActor);
    const { paymentId } = await giveBackCredit(db, shop.orgId, shop.client, { method: "cash" }, new Date(), shop.ownerActor);
    const cash = async () => (await openDay(db, shop.orgId, undefined, shop.ownerActor)).cashChange;
    expect([await owes(), await cash()]).toEqual([0, 0]);
    await cancelDuePayment(db, shop.orgId, paymentId, "It was UPI", new Date(), shop.ownerActor);
    expect([await owes(), await cash()]).toEqual([-50_000, 50_000]);
    await giveBackCredit(db, shop.orgId, shop.client, { method: "upi" }, new Date(), shop.ownerActor);
    expect([await owes(), await cash()]).toEqual([0, 50_000]);
  });
});

describe("a bill that waits for UPI", () => {
  const wait = () => save({ payments: [{ method: "cash", amountPaise: 20_000 }, { method: "upi", amountPaise: 30_000 }], awaitUpi: true });

  it("is not revenue before somebody taps Received", async () => {
    const res = await wait();
    expect(res.status).toBe("awaiting_payment");
    expect(await revenue()).toBe(0);
    expect((await clientList(db, shop.orgId))[0]).toMatchObject({ visits: 0, spend: 0 });
    const [open] = await awaitingBills(db, shop.orgId);
    expect(open).toMatchObject({ billNo: 1, total: 50_000, upiPaise: 30_000, customerName: "Ravi Kumar" });
    expect(open.upiLink).toContain("am=300.00");

    await expect(settleAwaiting(db, shop.orgId, res.visitId, { how: "upi" })).rejects.toMatchObject({ status: 409 });
    await expect(settleAwaiting(db, shop.orgId, res.visitId, { how: "upi", receivedPaise: 29_900 })).rejects.toMatchObject({ status: 409 });
    expect(await revenue()).toBe(0);
    await settleAwaiting(db, shop.orgId, res.visitId, { how: "upi", receivedPaise: 30_000, upiRefLast4: "0042" }, new Date(), shop.staffActor);
    expect(await revenue()).toBe(50_000);
    expect(await awaitingBills(db, shop.orgId)).toEqual([]);
    expect((await paymentsOf(res.visitId)).map((p) => [p.method, p.amount, p.upiRefLast4, p.receivedAt !== null])).toEqual([["cash", 20_000, "", true], ["upi", 30_000, "0042", true]]);
  });

  it("can be paid in cash or put on dues instead", async () => {
    const a = await wait();
    expect((await settleAwaiting(db, shop.orgId, a.visitId, { how: "cash" })).payments.map((p) => p.method)).toEqual(["cash", "cash"]);
    const b = await wait();
    expect(await settleAwaiting(db, shop.orgId, b.visitId, { how: "due" })).toMatchObject({ duePaise: 30_000 });
    expect(await owes()).toBe(30_000);
    expect(await revenue()).toBe(100_000);
  });

  it("writes the bill message only once the bill is paid", async () => {
    await db.insert(t.consentRecords).values({ id: `ok-${n}`, orgId: shop.orgId, customerId: shop.client, purpose: "service_updates", granted: true, noticeVersion: "test", channel: "staff" });
    const messages = () => db.select().from(t.outbox).where(eq(t.outbox.orgId, shop.orgId));
    const res = await wait();
    expect(await messages()).toHaveLength(0);
    await settleAwaiting(db, shop.orgId, res.visitId, { how: "upi", receivedPaise: 30_000 });
    expect((await messages()).map((m) => m.body)).toEqual([expect.stringContaining("Bill #1: ₹500, ₹200 cash + ₹300 UPI.")]);
  });
});

describe("discount, tip and helpers", () => {
  it("lets staff give 10% and needs the owner for more", async () => {
    await expect(save({ discount: { kind: "percent", percent: 11 } })).rejects.toMatchObject({ status: 403 });
    expect((await save({ discount: { kind: "amount", paise: 5_000 } })).bill.total).toBe(45_000);
    expect((await save({ discount: { kind: "percent", percent: 40 } }, shop.ownerActor)).bill.total).toBe(30_000);
    expect((await billsOf(shop.orgId)).map((b) => [b.manualDiscount, b.discount])).toEqual([[5_000, 5_000], [20_000, 20_000]]);
  });

  it("keeps the tip out of the bill and adds a UPI tip to the QR", async () => {
    const input = bill500({ method: "upi", tip: { paise: 5_000, method: "upi", stylistId: shop.helper } });
    const preview = await previewCheckout(db, shop.orgId, input);
    expect(preview).toMatchObject({ upiPaise: 55_000, bill: { total: 50_000 } });
    expect(preview.upiLink).toContain("am=550.00");
    await expect(checkout(db, shop.orgId, { ...input, receivedPaise: 50_000 })).rejects.toMatchObject({ status: 409 });
    const res = await checkout(db, shop.orgId, { ...input, receivedPaise: 55_000 });
    expect((await paymentsOf(res.visitId)).map((p) => p.amount)).toEqual([50_000]);
    expect(await revenue()).toBe(50_000);
    expect(await billsOf(shop.orgId)).toMatchObject([{ total: 50_000, tip: 5_000, tipMethod: "upi", tipStylistId: shop.helper }]);
    await expect(save({ tip: { paise: 5_000, method: "cash", stylistId: other.barber } })).rejects.toMatchObject({ status: 404 });
  });

  it("gives each barber their own line and commission", async () => {
    await save({ lineStylistIds: [null, shop.helper] });
    const rows = (await dashboard(db, shop.orgId, 1)).byStylist;
    expect(rows.map((r) => [r.name, r.revenue, r.serviceCommission])).toEqual([["Main Barber", 30_000, 15_000], ["Second Barber", 20_000, 8_000]]);
  });
});

describe("two taps at the same time", () => {
  it("uses the last package session once and tells the other person", async () => {
    const pack = await sellFacials(1);
    const input = { ...bill500(), serviceIds: [shop.cut], expectedTotalPaise: 0 };
    const results = await Promise.allSettled([checkout(db, shop.orgId, input), checkout(db, shop.orgId, input)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const failed = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(failed.reason).toMatchObject({ status: 409, message: expect.stringContaining("the bill is now ₹300, not ₹0") });
    expect(await sessionsLeft(pack.id)).toBe(0);
    expect(await billsOf(shop.orgId)).toHaveLength(1);
  });

  it("saves one bill for one form, whatever the number of taps", async () => {
    const results = await Promise.all([1, 2, 3].map(() => save({ requestKey: "same-form", duePaise: 20_000 })));
    expect(new Set(results.map((r) => r.visitId)).size).toBe(1);
    expect(await billsOf(shop.orgId)).toHaveLength(1);
    expect(await owes()).toBe(20_000);
    // Another shop may use the same key.
    await checkout(db, other.orgId, { customerId: other.client, stylistId: other.barber, serviceIds: [other.cut], method: "cash", requestKey: "same-form" });
    expect(await billsOf(other.orgId)).toHaveLength(1);
  });

  it("gives 20 bills 20 different numbers", async () => {
    const results = await Promise.all(Array.from({ length: 20 }, () => save()));
    expect(new Set(results.map((r) => r.billNo)).size).toBe(20);
  });

  it("cancels once, sells once, takes a due once and confirms UPI once", async () => {
    const res = await save({ duePaise: 20_000 });
    const pays = await Promise.allSettled([1, 2].map(() => payDues(db, shop.orgId, shop.client, { amountPaise: 20_000, method: "cash" })));
    expect(pays.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const voids = await Promise.allSettled([1, 2].map(() => voidBill(db, shop.orgId, res.visitId, "Wrong bill", new Date(), shop.ownerActor)));
    expect(voids.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await owes()).toBe(-20_000);

    await db.insert(t.packages).values({ id: `twice-${n}`, orgId: shop.orgId, name: "Pass", serviceId: shop.cut, sessions: 4, pricePaise: 90_000, validityDays: 90 });
    const sale = { customerId: shop.client, kind: "package" as const, planId: `twice-${n}`, method: "cash" as const, requestKey: "sale-form" };
    await Promise.all([1, 2].map(() => sellPlan(db, shop.orgId, sale)));
    expect((await clientDetail(db, shop.orgId, shop.client)).packages).toHaveLength(1);

    const waiting = await checkout(db, shop.orgId, { ...bill500(), serviceIds: [shop.shave], method: "upi", awaitUpi: true });
    const settled = await Promise.allSettled([1, 2].map(() => settleAwaiting(db, shop.orgId, waiting.visitId, { how: "upi", receivedPaise: 20_000 })));
    expect(settled.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });
});

describe("another business", () => {
  it("cannot read, bill, pay or cancel anything of this shop", async () => {
    const pack = await sellFacials(2);
    const res = await save({ duePaise: 20_000, serviceIds: [shop.shave, shop.shave] });
    const waiting = await save({ method: "upi", awaitUpi: true, serviceIds: [shop.shave] });
    const { paymentId } = await payDues(db, shop.orgId, shop.client, { amountPaise: 5_000, method: "cash" });
    const by = other.ownerActor;
    const refused = [
      () => clientDetail(db, other.orgId, shop.client),
      () => previewCheckout(db, other.orgId, bill500()),
      () => checkout(db, other.orgId, bill500(), new Date(), by),
      () => checkout(db, other.orgId, { ...bill500(), customerId: other.client }, new Date(), by),
      () => payDues(db, other.orgId, shop.client, { amountPaise: 100, method: "cash" }, new Date(), by),
      () => writeOffDues(db, other.orgId, shop.client, { amountPaise: 100, reason: "Not mine" }, new Date(), by),
      () => giveBackCredit(db, other.orgId, shop.client, { method: "cash" }, new Date(), by),
      () => cancelDuePayment(db, other.orgId, paymentId, "Not mine", new Date(), by),
      () => voidBill(db, other.orgId, res.visitId, "Not mine", new Date(), by),
      () => settleAwaiting(db, other.orgId, waiting.visitId, { how: "cash" }, new Date(), by),
      () => cancelSale(db, other.orgId, "package", pack.id, "Not mine", new Date(), by),
    ];
    for (const call of refused) await expect(call()).rejects.toMatchObject({ status: 404 });
    expect(await awaitingBills(db, other.orgId)).toEqual([]);
    expect((await clientList(db, other.orgId)).map((c) => c.owes)).toEqual([0]);
    expect(await billsOf(other.orgId)).toHaveLength(0);
    expect(await owes()).toBe(15_000);
  });
});

import { beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import type { DB } from "./client";
import { createMemoryDb } from "./pglite";
import * as t from "./schema";
import { resetDemo, seedDemo } from "./seed";
import { checkout, clientList, dashboard, importHistory, moneyOfVisits, openDay, pastCloses, setupState } from "../store";

let db: DB;
let orgId: string;

beforeAll(async () => {
  db = await createMemoryDb();
  ({ orgId } = await seedDemo(db));
});

describe("demo salon", () => {
  it("shows bills whose payments and dues add up, some of them split", async () => {
    const bills = await db.select().from(t.visits).where(eq(t.visits.orgId, orgId));
    const money = await moneyOfVisits(db, orgId, bills);
    for (const b of bills) {
      const m = money.get(b.id)!;
      expect(m.parts.reduce((s, p) => s + p.amountPaise, 0) + m.duePaise).toBe(b.total);
    }
    expect([...money.values()].some((m) => m.parts.length === 2)).toBe(true);
  });

  it("has three clients with open dues, on the list and on the dashboard", async () => {
    const owing = (await clientList(db, orgId)).filter((c) => c.owes > 0);
    expect(owing).toHaveLength(3);
    expect((await dashboard(db, orgId)).dues).toEqual({ clients: 3, totalPaise: owing.reduce((s, c) => s + c.owes, 0) });
  });

  it("has closed days, one with ₹150 missing, and an open day with something to check", async () => {
    const closes = await pastCloses(db, orgId);
    expect(closes.map((c) => c.difference)).toEqual([0, 0, -15_000, 0, 0, 0]);
    const day = await openDay(db, orgId);
    expect(day).toMatchObject({ openingFloat: 50_000, totals: { bills: { count: 4 }, waiting: { count: 1 }, tips: { upi: 5_000 } }, tipsToHandOver: [{ amountPaise: 5_000 }] });
    // Everything since the first closed day is in exactly one close.
    const cash = closes.reduce((s, c) => s + c.totals.cash.bills, 0) + day.totals.cash.bills;
    const from = closes[closes.length - 1].from;
    const rows = await db.select().from(t.payments).where(eq(t.payments.orgId, orgId));
    expect(cash).toBe(rows.filter((p) => p.method === "cash" && p.kind === "bill" && p.receivedAt!.getTime() > from).reduce((s, p) => s + p.amount, 0));
  });

  it("has an old client list whose people still have to be asked about messages", async () => {
    const [owner] = await db.select().from(t.users).where(and(eq(t.users.orgId, orgId), eq(t.users.role, "owner")));
    const history = await importHistory(db, orgId, new Date(), { userId: owner.id, role: "owner" });
    expect(history.batches).toMatchObject([{ counts: { added: 5, updated: 0, same: 0, bad: 0 }, canUndo: true, byName: "Rakesh Jain" }]);
    expect(history.notices).toHaveLength(4);
    const old = (await clientList(db, orgId)).filter((c) => c.lastVisitOn !== null);
    expect(old).toHaveLength(4);
    expect(old.every((c) => !c.marketing && !c.serviceUpdates && c.visits === 0)).toBe(true);
    expect(await setupState(db, orgId)).toMatchObject({ isDone: true, shopType: "unisex" });
  });

  it("can be reset after new bills, dues and payments", async () => {
    const [client] = await clientList(db, orgId);
    const [service] = await db.select().from(t.services).where(eq(t.services.orgId, orgId));
    const [barber] = await db.select().from(t.stylists).where(eq(t.stylists.orgId, orgId));
    await checkout(db, orgId, { customerId: client.id, stylistId: barber.id, serviceIds: [service.id], method: "cash", requestKey: "reset-1" });
    await resetDemo(db);
    expect(await db.select().from(t.savedActions)).toHaveLength(0);
    expect(await db.select().from(t.orgs)).toHaveLength(1);
  });
});

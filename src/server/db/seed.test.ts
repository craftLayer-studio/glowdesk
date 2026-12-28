import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { DB } from "./client";
import { createMemoryDb } from "./pglite";
import * as t from "./schema";
import { resetDemo, seedDemo } from "./seed";
import { checkout, clientList, dashboard, moneyOfVisits } from "../store";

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

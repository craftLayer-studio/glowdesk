import type { DB } from "../db/client";
import * as t from "../db/schema";
import type { Actor } from "./guard";
import { newId } from "./ids";

/** Tests only: a small real (not demo) shop with one owner, one staff login, two barbers, two services and one client. */
export async function createTestShop(db: DB, n: number) {
  const orgId = newId();
  const ids = { owner: newId(), staff: newId(), barber: newId(), helper: newId(), cut: newId(), shave: newId(), client: newId() };
  await db.insert(t.orgs).values({ id: orgId, name: `Test Shop ${n}`, city: "Indore", chairs: 2, openMinute: 540, closeMinute: 1260, qrToken: `test-qr-${n}`, upiVpa: "shop@bank" });
  await db.insert(t.users).values([
    { id: ids.owner, orgId, phone: `+9191000000${n}0`, name: "Owner", role: "owner" },
    { id: ids.staff, orgId, phone: `+9191000000${n}1`, name: "Desk", role: "staff" },
  ]);
  await db.insert(t.stylists).values([
    { id: ids.barber, orgId, name: "Main Barber", commissionValue: 50 },
    { id: ids.helper, orgId, name: "Second Barber", commissionValue: 40 },
  ]);
  await db.insert(t.services).values([
    { id: ids.cut, orgId, name: "Haircut", category: "Hair", pricePaise: 30_000, durationMin: 25, cycleDays: 28 },
    { id: ids.shave, orgId, name: "Shave", category: "Grooming", pricePaise: 20_000, durationMin: 15, cycleDays: 7 },
  ]);
  await db.insert(t.customers).values({ id: ids.client, orgId, phone: `+9192000000${n}0`, name: "Ravi Kumar" });
  const owner: Actor = { userId: ids.owner, role: "owner" };
  const staff: Actor = { userId: ids.staff, role: "staff" };
  return { orgId, ...ids, ownerActor: owner, staffActor: staff };
}

export type TestShop = Awaited<ReturnType<typeof createTestShop>>;

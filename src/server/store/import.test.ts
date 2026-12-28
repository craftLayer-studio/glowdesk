import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { DAY_MS, guessColumns, istDate, parseTable } from "@/domain";
import type { DB } from "../db/client";
import { createMemoryDb } from "../db/pglite";
import * as t from "../db/schema";
import {
  cancelSale,
  checkout,
  clientDetail,
  clientList,
  dashboard,
  importClients,
  importHistory,
  markNoticeOpened,
  openDay,
  preferences,
  previewImport,
  runNudges,
  savePreferences,
  setClientConsent,
  undoImport,
  type ImportInput,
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
  await db.update(t.customers).set({ phone: "+919200000001" }).where(eq(t.customers.id, shop.client));
});

const NOW = new Date();
const inDays = (days: number) => istDate(NOW.getTime() + days * DAY_MS);

/** The same steps as the screen: read the text, guess the columns, send all of it. */
function list(text: string, extra: Partial<ImportInput> = {}): ImportInput {
  const grid = parseTable(text);
  return { grid, ...guessColumns(grid), skip: [], source: "paste", fileName: "", ...extra };
}

const bring = (input: ImportInput, at = NOW) => importClients(db, shop.orgId, input, at, shop.ownerActor);
const clientsOf = (orgId: string) => db.select().from(t.customers).where(eq(t.customers.orgId, orgId)).orderBy(t.customers.name);
const byPhone = async (phone: string) => (await db.select().from(t.customers).where(and(eq(t.customers.orgId, shop.orgId), eq(t.customers.phone, phone))))[0];
const bill = (customerId: string, extra = {}) => checkout(db, shop.orgId, { customerId, stylistId: shop.barber, serviceIds: [shop.cut], method: "cash", ...extra }, new Date(), shop.ownerActor);

async function addPackage(name = "Haircut pass", sessions = 6) {
  const id = `import-pack-${n}`;
  await db.insert(t.packages).values({ id, orgId: shop.orgId, name, serviceId: shop.cut, sessions, pricePaise: 150_000, validityDays: 90 });
  return id;
}

describe("client import", () => {
  it("makes one client of three spellings of the same phone", async () => {
    const r = await bring(list("Name\tPhone\nNeha Sharma\t+91 98765 43210\nNeha S\t09876543210\nNeha\t9876543210"));
    expect(r.counts).toEqual({ added: 1, updated: 0, same: 2, bad: 0 });
    expect((await clientsOf(shop.orgId)).filter((c) => c.phone === "+919876543210").map((c) => c.name)).toEqual(["Neha Sharma"]);
  });

  it("saves three good rows and gives two bad ones back with the reason", async () => {
    const input = list("Name,Phone,Last visit\nAsha,9876500001,5/1/2026\nBina,12345,\nChetan,9876500003,\nDev,9876500004,99/99/2026\nEkta,9876500005,05-01-26");
    const preview = await previewImport(db, shop.orgId, input, NOW, shop.ownerActor);
    expect(preview.rows.map((r) => r.status)).toEqual(["new", "bad", "new", "bad", "new"]);
    expect(await clientsOf(shop.orgId)).toHaveLength(1);

    const r = await bring(input);
    expect(r.counts).toMatchObject({ added: 3, bad: 2 });
    expect(r.bad.map((b) => [b.line, b.problem])).toEqual([
      [3, "This phone number is not right. It needs 10 digits and starts with 6, 7, 8 or 9"],
      [5, '"99/99/2026" is not a date. Write it like 5/1/2027'],
    ]);
    expect((await clientsOf(shop.orgId)).map((c) => [c.name, c.lastVisitOn])).toEqual([["Asha", "2026-01-05"], ["Chetan", null], ["Ekta", "2026-01-05"], ["Ravi Kumar", null]]);
  });

  it("adds nobody the second time, with or without a phone", async () => {
    await addPackage();
    const input = list(`Name,Phone,Due,Package,Sessions left,Valid till,Notes\nAsha,9876500001,500,haircut PASS,4,${inDays(30)},Likes tea\nOld Uncle,,,,,,Comes on Sunday`);
    expect((await bring(input)).counts).toEqual({ added: 2, updated: 0, same: 0, bad: 0 });
    const again = await bring(input);
    expect(again).toMatchObject({ batchId: null, counts: { added: 0, updated: 0, same: 2, bad: 0 } });
    const asha = await byPhone("+919876500001");
    const detail = await clientDetail(db, shop.orgId, asha.id);
    expect(detail.dues.owes).toBe(50_000);
    expect(detail.packages).toMatchObject([{ name: "Haircut pass", sessionsLeft: 4, isImported: true }]);
    expect(await clientsOf(shop.orgId)).toHaveLength(3);
    expect((await importHistory(db, shop.orgId, NOW, shop.ownerActor)).batches).toHaveLength(1);
  });

  it("saves once when two people import the same list at the same time", async () => {
    const input = list("Name,Phone,Due\nAsha,9876500001,500\nBina,9876500002,");
    const [a, b] = await Promise.all([bring({ ...input, requestKey: "tap-a" }), bring({ ...input, requestKey: "tap-b" })]);
    expect(a.counts.added + b.counts.added).toBe(2);
    const [c, d] = await Promise.all([bring({ ...input, requestKey: "tap-a" }), bring({ ...input, requestKey: "tap-a" })]);
    expect(c).toEqual(d);
    expect((await clientDetail(db, shop.orgId, (await byPhone("+919876500001")).id)).dues.owes).toBe(50_000);
  });

  it("fills blanks of a client who is already here and never changes the saved name", async () => {
    const input = list(`Name,Phone,Birthday,Service,Notes\nRavi K,9200000001,5 Jan,HAIRCUT,Sensitive skin`);
    const preview = await previewImport(db, shop.orgId, input, NOW, shop.ownerActor);
    expect(preview.rows[0]).toMatchObject({ status: "update", remark: "Saved here as Ravi Kumar. That name stays" });
    await bring(input);
    const [ravi] = await db.select().from(t.customers).where(eq(t.customers.id, shop.client));
    expect(ravi).toMatchObject({ name: "Ravi Kumar", birthdayMd: "01-05", lastServiceId: shop.cut, notes: "Sensitive skin", source: "app" });
    await bring(list(`Name,Phone,Notes\nRavi,9200000001,Something else`));
    expect((await clientDetail(db, shop.orgId, shop.client)).notes).toBe("Sensitive skin");
  });

  it("keeps a service that is not on the menu as a note", async () => {
    await bring(list("Name,Phone,Service\nAsha,9876500001,Keratin"));
    expect(await byPhone("+919876500001")).toMatchObject({ lastServiceId: null, notes: "Last service: Keratin" });
  });

  it("refuses a package that the shop does not have, and money in two rows of one client", async () => {
    await addPackage("Haircut pass", 6);
    const r = await previewImport(db, shop.orgId, list(`Name,Phone,Due,Package,Sessions left,Valid till\nAsha,9876500001,,Spa pass,2,${inDays(9)}\nBina,9876500002,,Haircut pass,7,${inDays(9)}\nChetan,9876500003,100,,,\nChetan,9876500003,200,,,`), NOW, shop.ownerActor);
    expect(r.rows.map((x) => x.problem)).toEqual(['There is no package "Spa pass". Add it in Packages first', '"Haircut pass" has only 6 sessions', null, "Same client as row 4. Put the dues and the package in one row"]);
  });

  it("does not count an old package or old dues as money of today", async () => {
    await addPackage();
    await bring(list(`Name,Phone,Due,Package,Sessions left,Valid till\nAsha,9876500001,500,Haircut pass,4,${inDays(30)}`));
    expect(await dashboard(db, shop.orgId, 1)).toMatchObject({ planSales: 0, revenue: 0, dues: { clients: 1, totalPaise: 50_000 } });
    const day = await openDay(db, shop.orgId, new Date(Date.now() + 1000), shop.ownerActor);
    expect(day.totals.cash.planSales).toBe(0);
    expect(day.totals.dues.given).toBe(0);
  });

  it("lets the owner cancel an imported package without giving money back, and bring the right one", async () => {
    await addPackage();
    const row = (left: number) => list(`Name,Phone,Package,Sessions left,Valid till\nAsha,9876500001,Haircut pass,${left},${inDays(30)}`);
    await bring(row(4));
    const asha = await byPhone("+919876500001");
    const [wrong] = (await clientDetail(db, shop.orgId, asha.id)).packages;
    expect(await cancelSale(db, shop.orgId, "package", wrong.id, "Typed the wrong number", new Date(), shop.ownerActor)).toMatchObject({ giveBackPaise: 0 });
    await bring(row(3));
    const [right] = (await clientDetail(db, shop.orgId, asha.id)).packages;
    expect(right.sessionsLeft).toBe(3);
    await bill(asha.id);
    await expect(cancelSale(db, shop.orgId, "package", right.id, "Changed my mind", new Date(), shop.ownerActor)).rejects.toThrow("already used");
  });

  it("is for the owner, needs a usable list and takes at most 2,000 rows", async () => {
    const input = list("Name,Phone\nAsha,9876500001");
    await expect(importClients(db, shop.orgId, input, NOW, shop.staffActor)).rejects.toThrow("Only the owner");
    await expect(bring({ ...input, columns: {} })).rejects.toThrow("Choose which column");
    await expect(bring({ ...input, skip: [2] })).rejects.toThrow("no rows");
    const many = list(["Name,Phone", ...Array.from({ length: 2001 }, (_, i) => `Client ${i},98${String(i).padStart(8, "0")}`)].join("\n"));
    await expect(bring(many)).rejects.toThrow("at most 2,000");
    const r = await bring({ ...many, skip: [2] });
    expect(r.counts.added).toBe(2000);
  });
});

describe("messages to imported clients", () => {
  it("sends no offers until the client says yes on the page behind the notice", async () => {
    await bring(list("Name,Phone\nAsha,9876500001"));
    const asha = await byPhone("+919876500001");
    expect(await db.select().from(t.consentRecords).where(eq(t.consentRecords.customerId, asha.id))).toHaveLength(0);
    await bill(asha.id);
    const due = new Date(Date.now() + 29 * DAY_MS);
    expect(await runNudges(db, shop.orgId, due)).toEqual({ sent: 0 });

    await savePreferences(db, asha.preferenceToken!, { serviceUpdates: true, marketing: true });
    expect(await runNudges(db, shop.orgId, due)).toEqual({ sent: 1 });
  });

  it("lists who still needs the notice, and says opened instead of sent", async () => {
    await bring(list("Name,Phone\nAsha,9876500001\nOld Uncle,\n,9876500002"));
    const history = () => importHistory(db, shop.orgId, NOW, shop.ownerActor);
    const first = await history();
    expect(first.notices.map((x) => x.name)).toEqual(["Asha", "Client 0002"]);
    const asha = await byPhone("+919876500001");
    expect(decodeURIComponent(first.notices[0].link)).toContain(`Namaste Asha, this is Test Shop ${n - 1}.`);
    expect(decodeURIComponent(first.notices[0].link)).toContain(`/p/${asha.preferenceToken}`);
    expect(decodeURIComponent(first.notices[1].link)).toContain("Namaste, this is");

    await markNoticeOpened(db, shop.orgId, asha.id, NOW, shop.ownerActor);
    expect(await history()).toMatchObject({ notices: [{ name: "Client 0002" }], openedCount: 1 });
    await savePreferences(db, asha.preferenceToken!, { serviceUpdates: false, marketing: false });
    expect((await history()).openedCount).toBe(0);
    await expect(markNoticeOpened(db, other.orgId, asha.id, NOW, other.ownerActor)).rejects.toThrow("not found");
  });

  it("never turns offers back on from the link after a no, and shows no name or phone there", async () => {
    await bring(list("Name,Phone\nAsha,9876500001"));
    const token = (await byPhone("+919876500001")).preferenceToken!;
    const page = await preferences(db, token);
    expect(page).toMatchObject({ hasAnswered: false, marketing: false, isMarketingLocked: false });
    expect(JSON.stringify(page)).not.toMatch(/Asha|98765/);

    await savePreferences(db, token, { serviceUpdates: true, marketing: false });
    expect(await preferences(db, token)).toMatchObject({ hasAnswered: true, serviceUpdates: true, isMarketingLocked: true });
    await expect(savePreferences(db, token, { serviceUpdates: true, marketing: true })).rejects.toMatchObject({ status: 409 });
    await expect(preferences(db, "wrong-token")).rejects.toMatchObject({ status: 404 });
  });

  it("refuses a yes for a client without a phone", async () => {
    await bring(list("Name,Phone\nOld Uncle,\nAsha,9876500001"));
    const uncle = (await clientsOf(shop.orgId)).find((c) => c.name === "Old Uncle")!;
    expect(uncle.preferenceToken).toBeNull();
    await expect(setClientConsent(db, shop.orgId, uncle.id, "marketing", true)).rejects.toThrow("no phone number");
  });
});

describe("undo an import", () => {
  const undo = (batchId: string, at = new Date()) => undoImport(db, shop.orgId, batchId, at, shop.ownerActor);

  it("removes clients without a bill, keeps the one with a bill, and is refused to another shop", async () => {
    await addPackage();
    const { batchId } = await bring(list(`Name,Phone,Due,Package,Sessions left,Valid till\nAsha,9876500001,500,Haircut pass,4,${inDays(30)}\nBina,9876500002,200,Haircut pass,2,${inDays(30)}\nOld Uncle,,,,,`));
    const asha = await byPhone("+919876500001");
    await bill(asha.id);

    await expect(undoImport(db, other.orgId, batchId!, new Date(), other.ownerActor)).rejects.toMatchObject({ status: 404 });
    await expect(undoImport(db, shop.orgId, batchId!, new Date(), shop.staffActor)).rejects.toMatchObject({ status: 403 });
    expect(await undo(batchId!)).toEqual({ removed: 2, kept: 1 });

    expect((await clientsOf(shop.orgId)).map((c) => c.name)).toEqual(["Asha", "Ravi Kumar"]);
    const kept = await clientDetail(db, shop.orgId, asha.id);
    expect(kept.dues.owes).toBe(50_000);
    expect(kept.packages).toMatchObject([{ sessionsLeft: 3 }]);
    await expect(undo(batchId!)).rejects.toMatchObject({ status: 409 });
  });

  it("takes old dues off a client who was here before, but not the client", async () => {
    await bill(shop.client);
    const { batchId } = await bring(list(`Name,Phone,Due\nRavi,9200000001,700`), new Date(Date.now() + 1000));
    expect((await clientDetail(db, shop.orgId, shop.client)).dues.owes).toBe(70_000);
    await undo(batchId!, new Date(Date.now() + 2000));
    expect((await clientDetail(db, shop.orgId, shop.client)).dues.owes).toBe(0);
    expect((await clientList(db, shop.orgId)).map((c) => c.visits)).toEqual([1]);
  });

  it("keeps a client who answered the notice, and closes after seven days", async () => {
    const { batchId } = await bring(list("Name,Phone\nAsha,9876500001\nBina,9876500002"));
    await savePreferences(db, (await byPhone("+919876500001")).preferenceToken!, { serviceUpdates: false, marketing: false });
    await expect(undo(batchId!, new Date(NOW.getTime() + 8 * DAY_MS))).rejects.toThrow("7 days only");
    expect(await undo(batchId!)).toEqual({ removed: 1, kept: 1 });
  });

  it("undoes once when the button is tapped twice", async () => {
    const { batchId } = await bring(list("Name,Phone\nAsha,9876500001"));
    const taps = await Promise.allSettled([undo(batchId!), undo(batchId!)]);
    expect(taps.map((x) => x.status).sort()).toEqual(["fulfilled", "rejected"]);
  });
});

describe("two shops", () => {
  it("keeps the same phone, the same list and the history apart", async () => {
    const input = list("Name,Phone\nAsha,9876500001\nOld Uncle,");
    await bring(input);
    const theirs = await importClients(db, other.orgId, input, NOW, other.ownerActor);
    expect(theirs.counts.added).toBe(2);
    expect((await importHistory(db, other.orgId, NOW, other.ownerActor)).batches).toHaveLength(1);
    expect(await clientsOf(shop.orgId)).toHaveLength(3);
    expect(await clientsOf(other.orgId)).toHaveLength(3);
  });
});

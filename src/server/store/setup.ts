import { and, asc, eq } from "drizzle-orm";
import { READY_PLANS, SHOP_DEFAULTS, type MenuItem, type ReadyPlan, type ShopType } from "@/domain";
import type { DB, Tx } from "../db/client";
import { membershipPlans, orgs, packages, services, stylists } from "../db/schema";
import { cleanName } from "./customers";
import { StoreError } from "./errors";
import { DESK, lockOrg, once, requireOwner, type Actor } from "./guard";
import { newId } from "./ids";

/** Commission on packages and memberships a new barber sells (estimate). */
const PACKAGE_PERCENT = 10;
const MAX_PRICE_PAISE = 10_000_000;

export interface SetupInput {
  name: string;
  city: string;
  shopType: ShopType;
  openMinute: number;
  closeMinute: number;
  /** 0 is Sunday. Null: open every day. */
  weeklyOffDay: number | null;
  menu: (Pick<MenuItem, "name" | "category" | "gender" | "durationMin" | "cycleDays"> & { pricePaise: number })[];
  barbers: { name: string; sharePercent: number }[];
  /** Also add the ready prepaid plans of this shop type. */
  withPlans: boolean;
  requestKey?: string;
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** What the setup screen starts from. */
export async function setupState(db: DB, orgId: string) {
  const [[org], menu, team] = await Promise.all([
    db.select().from(orgs).where(eq(orgs.id, orgId)),
    db.select({ name: services.name, pricePaise: services.pricePaise, active: services.active }).from(services).where(eq(services.orgId, orgId)).orderBy(asc(services.sort)),
    db.select({ name: stylists.name }).from(stylists).where(and(eq(stylists.orgId, orgId), eq(stylists.active, true))).orderBy(asc(stylists.name)),
  ]);
  return {
    name: org.name,
    city: org.city,
    shopType: org.shopType,
    openMinute: org.openMinute,
    closeMinute: org.closeMinute,
    weeklyOffDay: org.weeklyOffDay,
    /** A shop that already has a menu and a team needs no setup. */
    isDone: org.setupDoneAt !== null || (menu.length > 0 && team.length > 0),
    menu,
    team: team.map((s) => s.name),
  };
}

function checkSetup(input: SetupInput) {
  if (input.name.trim().length < 2 || input.name.trim().length > 80) throw new StoreError("Type the name of your shop");
  if (input.openMinute < 0 || input.closeMinute > 1440 || input.closeMinute <= input.openMinute) throw new StoreError("Closing time must be after opening time");
  if (input.weeklyOffDay !== null && (!Number.isInteger(input.weeklyOffDay) || input.weeklyOffDay < 0 || input.weeklyOffDay > 6)) throw new StoreError("Choose the weekly day off from the list");
  for (const m of input.menu) {
    if (!Number.isInteger(m.pricePaise) || m.pricePaise <= 0 || m.pricePaise > MAX_PRICE_PAISE) throw new StoreError(`Type a price for ${m.name}, or remove it`);
    if (m.durationMin < 5 || m.durationMin > 480 || m.cycleDays < 0 || m.cycleDays > 365) throw new StoreError(`Check the minutes for ${m.name}`);
  }
  if (input.menu.some((m, i) => input.menu.findIndex((o) => sameName(o.name, m.name)) !== i)) throw new StoreError("Two services have the same name");
  for (const b of input.barbers) {
    if (b.name.trim().length < 2 || b.name.trim().length > 60) throw new StoreError("Type the name of each barber (2 to 60 letters)");
    if (!Number.isInteger(b.sharePercent) || b.sharePercent < 0 || b.sharePercent > 100) throw new StoreError(`The share of ${b.name} must be 0 to 100%`);
  }
}

/** Add what is missing, and set the price of what is already there. A service that is not on the list stays as it is. */
async function mergeMenu(tx: Tx, orgId: string, menu: SetupInput["menu"]) {
  const have = await tx.select().from(services).where(eq(services.orgId, orgId));
  const isNew = (m: SetupInput["menu"][number]) => !have.some((h) => sameName(h.name, m.name));
  for (const h of have) {
    const typed = menu.find((m) => sameName(m.name, h.name));
    if (typed && (typed.pricePaise !== h.pricePaise || !h.active)) await tx.update(services).set({ pricePaise: typed.pricePaise, active: true }).where(and(eq(services.orgId, orgId), eq(services.id, h.id)));
  }
  const rows = menu.filter(isNew).map((m, i) => ({ id: newId(), orgId, name: m.name.trim(), category: m.category, gender: m.gender, pricePaise: m.pricePaise, durationMin: m.durationMin, cycleDays: m.cycleDays, sort: have.length + i + 1 }));
  if (rows.length > 0) await tx.insert(services).values(rows);
  return { total: have.length + rows.length, added: rows.length };
}

/** Add new names. A barber who is already there keeps his own rule. */
async function mergeTeam(tx: Tx, orgId: string, barbers: SetupInput["barbers"]) {
  const have = await tx.select().from(stylists).where(eq(stylists.orgId, orgId));
  const fresh = barbers.filter((b, i) => !have.some((h) => sameName(h.name, b.name)) && barbers.findIndex((o) => sameName(o.name, b.name)) === i);
  const rows = fresh.map((b) => ({ id: newId(), orgId, name: cleanName(b.name), commissionType: "percent" as const, commissionValue: b.sharePercent, packagePercent: PACKAGE_PERCENT }));
  if (rows.length > 0) await tx.insert(stylists).values(rows);
  return { active: have.filter((h) => h.active).length + rows.length, added: rows.length };
}

async function addReadyPlans(tx: Tx, orgId: string, plans: readonly ReadyPlan[]) {
  const [menu, packs, members] = await Promise.all([
    tx.select().from(services).where(eq(services.orgId, orgId)),
    tx.select({ name: packages.name }).from(packages).where(eq(packages.orgId, orgId)),
    tx.select({ name: membershipPlans.name }).from(membershipPlans).where(eq(membershipPlans.orgId, orgId)),
  ]);
  for (const p of plans) {
    if ([...packs, ...members].some((h) => sameName(h.name, p.name))) continue;
    if (p.kind === "membership") {
      await tx.insert(membershipPlans).values({ id: newId(), orgId, name: p.name, pricePaise: p.pricePaise!, walletCreditPaise: p.creditPaise!, discountPercent: 0, validityDays: p.validityDays });
      continue;
    }
    // The owner may have removed the service from the list. Then there is nothing to sell.
    const service = menu.find((m) => sameName(m.name, p.serviceName!));
    if (service) await tx.insert(packages).values({ id: newId(), orgId, name: p.name, serviceId: service.id, sessions: p.sessions!, pricePaise: Math.round(service.pricePaise * p.timesPrice!), validityDays: p.validityDays });
  }
}

/** Set up the shop in one go. Safe to run again: nothing is added twice and nothing is removed. */
export async function runSetup(db: DB, orgId: string, input: SetupInput, now = new Date(), actor: Actor = DESK) {
  requireOwner(actor);
  checkSetup(input);
  return db.transaction(async (tx) => {
    const org = await lockOrg(tx, orgId);
    return once(tx, orgId, input.requestKey, async () => {
      const menu = await mergeMenu(tx, orgId, input.menu);
      const team = await mergeTeam(tx, orgId, input.barbers);
      if (menu.total === 0) throw new StoreError("Keep at least one service on the menu");
      if (team.active === 0) throw new StoreError("Add at least one barber. You can add yourself");
      if (input.withPlans) await addReadyPlans(tx, orgId, READY_PLANS[input.shopType]);
      // Later changes to these two live in Settings, so a second run leaves them alone. So does the first run of a
      // shop that worked before this screen existed.
      const isNewShop = org.setupDoneAt === null && (menu.total === menu.added || team.active === team.added);
      const firstTime = isNewShop ? { chairs: Math.min(50, team.active), duesLimitPaise: SHOP_DEFAULTS[input.shopType].duesLimitPaise } : {};
      await tx
        .update(orgs)
        .set({ name: input.name.trim(), city: input.city.trim(), shopType: input.shopType, openMinute: input.openMinute, closeMinute: input.closeMinute, weeklyOffDay: input.weeklyOffDay, setupDoneAt: org.setupDoneAt ?? now, ...firstTime })
        .where(eq(orgs.id, orgId));
      return { servicesAdded: menu.added, barbersAdded: team.added };
    });
  });
}

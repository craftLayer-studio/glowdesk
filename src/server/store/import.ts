import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, like, ne, notExists, or, sql, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { DAY_MS, IMPORT_UNDO_DAYS, istDate, istDateTime, MAX_IMPORT_ROWS, nameFromPhone, NO_PHONE_PREFIX, readRows, waMeLink, type ColumnMap } from "@/domain";
import type { Conn, DB, Tx } from "../db/client";
import { appointments, consentRecords, customerPackages, customers, duesLedger, importBatches, memberships, orgs, payments, queueEntries, users, visits } from "../db/schema";
import { appUrl } from "../config";
import { notFound, StoreError } from "./errors";
import { bookingTime, DESK, lockOrg, once, requireOwner, type Actor } from "./guard";
import { newId, newToken } from "./ids";
import { planImport, type PlannedRow } from "./import-plan";

const CHUNK = 200;
const MAX_NOTICES = 200;

export interface ImportInput {
  /** The sheet as the browser read it, header row included. */
  grid: string[][];
  hasHeader: boolean;
  columns: ColumnMap;
  /** Row numbers the owner left out. For a contact file these are all rows that are not ticked. */
  skip: number[];
  source: "paste" | "csv" | "vcf";
  fileName: string;
  requestKey?: string;
}

function rowsOf(input: ImportInput, now: Date) {
  const skip = new Set(input.skip);
  const rows = readRows(input.grid, input.hasHeader, input.columns, istDate(now.getTime())).filter((r) => !skip.has(r.line));
  if (rows.length === 0) throw new StoreError(input.source === "vcf" ? "Tick the people who are your clients" : "There are no rows to import");
  if (rows.length > MAX_IMPORT_ROWS) throw new StoreError(`This list has ${rows.length} rows. Import at most ${MAX_IMPORT_ROWS.toLocaleString("en-IN")} in one go: split it into two`);
  if (input.columns.name === undefined && input.columns.phone === undefined) throw new StoreError("Choose which column has the name or the phone number");
  return rows;
}

const countOf = (plan: readonly PlannedRow[]) => {
  const n = (status: PlannedRow["status"]) => plan.filter((p) => p.status === status).length;
  return { added: n("new"), updated: n("update"), same: n("same"), bad: n("bad") };
};

const shown = (p: PlannedRow) => ({ line: p.row.line, status: p.status, name: p.row.name, phone: p.row.phone, duePaise: p.duePaise, remark: p.remark, problem: p.row.problem });

/** What the import will do, row by row. Saves nothing. */
export async function previewImport(db: DB, orgId: string, input: ImportInput, now = new Date(), actor: Actor = DESK) {
  requireOwner(actor);
  const plan = await planImport(db, orgId, rowsOf(input, now));
  return { counts: countOf(plan), rows: plan.map(shown) };
}

async function inChunks<T>(rows: readonly T[], save: (part: T[]) => Promise<unknown>) {
  for (let i = 0; i < rows.length; i += CHUNK) await save(rows.slice(i, i + CHUNK));
}

/** The end of the last day, IST. */
const endOf = (date: string) => new Date(istDateTime(date, 24 * 60) - 1);

async function savePlan(tx: Tx, orgId: string, batchId: string, plan: readonly PlannedRow[], now: Date, actor: Actor) {
  const good = plan.filter((p) => p.status === "new" || p.status === "update").map((p) => ({ ...p, id: p.existing?.id ?? newId() }));
  // No consent record is written: these people have agreed to nothing yet.
  await inChunks(good.filter((p) => p.status === "new"), (part) =>
    tx.insert(customers).values(
      part.map((p) => ({
        id: p.id,
        orgId,
        phone: p.row.phone ?? `${NO_PHONE_PREFIX}${p.id}`,
        name: p.row.name,
        ...p.fields,
        source: "import" as const,
        importBatchId: batchId,
        importKey: p.importKey,
        preferenceToken: p.row.phone ? newToken() : null,
        createdAt: now,
      })),
    ),
  );
  // These ids exist, so every row becomes an update. One statement per part is much faster than one per client.
  await inChunks(good.filter((p) => p.status === "update" && Object.keys(p.fields).length > 0), (part) =>
    tx
      .insert(customers)
      .values(part.map((p) => ({ id: p.id, orgId, phone: p.existing!.phone, name: p.existing!.name, ...p.fields })))
      .onConflictDoUpdate({
        target: customers.id,
        set: {
          lastVisitOn: sql`coalesce(${customers.lastVisitOn}, excluded.last_visit_on)`,
          lastServiceId: sql`coalesce(${customers.lastServiceId}, excluded.last_service_id)`,
          birthdayMd: sql`coalesce(${customers.birthdayMd}, excluded.birthday_md)`,
          notes: sql`case when ${customers.notes} = '' then excluded.notes else ${customers.notes} end`,
        },
        setWhere: eq(customers.orgId, orgId),
      }),
  );
  await inChunks(good.filter((p) => p.duePaise > 0), (part) =>
    tx.insert(duesLedger).values(part.map((p) => ({ id: newId(), orgId, customerId: p.id, amount: p.duePaise, reason: "opening" as const, note: "From the old list", importBatchId: batchId, createdBy: actor.userId, createdAt: now }))),
  );
  await inChunks(good.filter((p) => p.pack !== null), (part) =>
    tx.insert(customerPackages).values(
      part.map((p) => ({ id: newId(), orgId, customerId: p.id, packageId: p.pack!.plan.id, sessionsLeft: p.pack!.sessionsLeft, expiresAt: endOf(p.pack!.expiresOn), pricePaise: p.pack!.plan.pricePaise, paymentMethod: "imported", importBatchId: batchId, createdAt: now })),
    ),
  );
}

/** Save the good rows, all of them or none. The bad ones come back with the reason. Running the same list again adds nobody twice. */
export async function importClients(db: DB, orgId: string, input: ImportInput, clock = new Date(), actor: Actor = DESK) {
  requireOwner(actor);
  const rows = rowsOf(input, clock);
  return db.transaction(async (tx) => {
    const now = bookingTime(await lockOrg(tx, orgId), clock);
    return once(tx, orgId, input.requestKey, async () => {
      const plan = await planImport(tx, orgId, rows);
      const counts = countOf(plan);
      const bad = plan.filter((p) => p.status === "bad").map(shown);
      // Nothing to save, so nothing to undo either.
      if (counts.added + counts.updated === 0) return { batchId: null, counts, bad };
      const batchId = newId();
      await tx.insert(importBatches).values({ id: batchId, orgId, source: input.source, fileName: input.fileName.slice(0, 120), rowCounts: counts, createdBy: actor.userId, createdAt: now });
      await savePlan(tx, orgId, batchId, plan, now, actor);
      return { batchId, counts, bad };
    });
  });
}

/**
 * Which of these clients have something of their own: a bill, a booking, a payment, an answer to the notice.
 * `since` leaves out what an older client had before the import.
 */
async function busyClients(tx: Tx, orgId: string, batchId: string, ids: string[], since: Date | null): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const of = (table: { orgId: PgColumn; customerId: PgColumn }, at: PgColumn, more?: SQL) => and(eq(table.orgId, orgId), inArray(table.customerId, ids), since ? gte(at, since) : undefined, more);
  const otherBatch = (column: PgColumn) => or(isNull(column), ne(column, batchId));
  const lists = await Promise.all([
    tx.select({ id: visits.customerId }).from(visits).where(of(visits, visits.createdAt)),
    tx.select({ id: queueEntries.customerId }).from(queueEntries).where(of(queueEntries, queueEntries.joinedAt)),
    tx.select({ id: appointments.customerId }).from(appointments).where(of(appointments, appointments.createdAt)),
    tx.select({ id: payments.customerId }).from(payments).where(of(payments, payments.createdAt)),
    tx.select({ id: memberships.customerId }).from(memberships).where(of(memberships, memberships.createdAt)),
    tx.select({ id: consentRecords.customerId }).from(consentRecords).where(of(consentRecords, consentRecords.createdAt)),
    tx.select({ id: duesLedger.customerId }).from(duesLedger).where(of(duesLedger, duesLedger.createdAt, otherBatch(duesLedger.importBatchId))),
    // A list that came after this one may have given the client dues or a package.
    tx.select({ id: customerPackages.customerId }).from(customerPackages).where(of(customerPackages, customerPackages.createdAt, otherBatch(customerPackages.importBatchId))),
  ]);
  return new Set(lists.flat().map((r) => r.id));
}

/**
 * Take an import back within some days. New clients with no activity go, with their old dues and packages.
 * Everybody who got a bill or any other entry since stays complete. Blanks that were filled on older clients stay filled.
 */
export async function undoImport(db: DB, orgId: string, batchId: string, now = new Date(), actor: Actor = DESK) {
  requireOwner(actor);
  return db.transaction(async (tx) => {
    await lockOrg(tx, orgId);
    const [batch] = await tx.select().from(importBatches).where(and(eq(importBatches.orgId, orgId), eq(importBatches.id, batchId)));
    if (!batch) throw notFound("Import");
    if (batch.status === "undone") throw new StoreError("This import is already undone", 409);
    if (now.getTime() > batch.createdAt.getTime() + IMPORT_UNDO_DAYS * DAY_MS) throw new StoreError(`An import can be undone for ${IMPORT_UNDO_DAYS} days only`, 409);
    const [created, dues, packs] = await Promise.all([
      tx.select({ id: customers.id }).from(customers).where(and(eq(customers.orgId, orgId), eq(customers.importBatchId, batchId))),
      tx.select({ id: duesLedger.customerId }).from(duesLedger).where(and(eq(duesLedger.orgId, orgId), eq(duesLedger.importBatchId, batchId))),
      tx.select({ id: customerPackages.customerId }).from(customerPackages).where(and(eq(customerPackages.orgId, orgId), eq(customerPackages.importBatchId, batchId))),
    ]);
    const isNew = new Set(created.map((c) => c.id));
    const older = [...new Set([...dues, ...packs].map((c) => c.id))].filter((id) => !isNew.has(id));
    const busyNew = await busyClients(tx, orgId, batchId, [...isNew], null);
    const busyOlder = await busyClients(tx, orgId, batchId, older, batch.createdAt);
    const removable = [...isNew].filter((id) => !busyNew.has(id));
    const idle = [...removable, ...older.filter((id) => !busyOlder.has(id))];
    await inChunks(idle, async (ids) => {
      await tx.delete(duesLedger).where(and(eq(duesLedger.orgId, orgId), eq(duesLedger.importBatchId, batchId), inArray(duesLedger.customerId, ids)));
      await tx.delete(customerPackages).where(and(eq(customerPackages.orgId, orgId), eq(customerPackages.importBatchId, batchId), inArray(customerPackages.customerId, ids)));
    });
    await inChunks(removable, (ids) => tx.delete(customers).where(and(eq(customers.orgId, orgId), eq(customers.importBatchId, batchId), inArray(customers.id, ids))));
    await tx.update(importBatches).set({ status: "undone", undoneAt: now, undoneBy: actor.userId }).where(and(eq(importBatches.orgId, orgId), eq(importBatches.id, batchId)));
    return { removed: removable.length, kept: created.length - removable.length };
  });
}

const noAnswer = (conn: Conn, orgId: string) => notExists(conn.select({ one: sql`1` }).from(consentRecords).where(and(eq(consentRecords.orgId, orgId), eq(consentRecords.customerId, customers.id))));

/** Past imports, and the imported clients who still have to get the notice. A person sends each one from their own WhatsApp. */
export async function importHistory(db: DB, orgId: string, now = new Date(), actor: Actor = DESK) {
  requireOwner(actor);
  const waiting = and(eq(customers.orgId, orgId), eq(customers.source, "import"), like(customers.phone, "+%"), isNotNull(customers.preferenceToken), noAnswer(db, orgId));
  const [[org], batches, clients, [{ n }]] = await Promise.all([
    db.select().from(orgs).where(eq(orgs.id, orgId)),
    db.select({ b: importBatches, byName: users.name }).from(importBatches).leftJoin(users, eq(users.id, importBatches.createdBy)).where(eq(importBatches.orgId, orgId)).orderBy(desc(importBatches.createdAt)).limit(20),
    db.select().from(customers).where(and(waiting, isNull(customers.noticeOpenedAt))).orderBy(asc(customers.name)).limit(MAX_NOTICES),
    db.select({ n: sql<number>`count(*)::int` }).from(customers).where(and(waiting, isNotNull(customers.noticeOpenedAt))),
  ]);
  return {
    batches: batches.map(({ b, byName }) => ({
      id: b.id,
      at: b.createdAt.getTime(),
      source: b.source,
      fileName: b.fileName,
      counts: b.rowCounts,
      byName,
      isUndone: b.status === "undone",
      canUndo: b.status === "done" && now.getTime() <= b.createdAt.getTime() + IMPORT_UNDO_DAYS * DAY_MS,
    })),
    notices: clients.map((c) => ({
      id: c.id,
      name: c.name,
      phone: c.phone,
      link: waMeLink(
        c.phone,
        `Namaste${c.name === nameFromPhone(c.phone) ? "" : ` ${c.name.split(" ")[0]}`}, this is ${org.name}. We now keep our client list in an app. May we message you on WhatsApp about your visits, and about offers? Please choose here: ${appUrl()}/p/${c.preferenceToken} If you do nothing, we will not message you.`,
      ),
    })),
    /** Opened in WhatsApp, but the client has not answered. */
    openedCount: n,
  };
}

/** The owner opened the notice for this client in WhatsApp. Whether it was sent, only the owner knows. */
export async function markNoticeOpened(db: DB, orgId: string, customerId: string, now = new Date(), actor: Actor = DESK) {
  requireOwner(actor);
  const done = await db.update(customers).set({ noticeOpenedAt: now }).where(and(eq(customers.orgId, orgId), eq(customers.id, customerId), isNotNull(customers.preferenceToken))).returning({ id: customers.id });
  if (done.length === 0) throw notFound("Client");
  return { ok: true };
}

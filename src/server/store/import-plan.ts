import { createHash } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { mergeRows, nameFromPhone, nameOnlyKey, type ImportRow } from "@/domain";
import type { Conn } from "../db/client";
import { customerPackages, customers, duesLedger, packages, services } from "../db/schema";

type Customer = typeof customers.$inferSelect;
type Pack = typeof packages.$inferSelect;

/** What will happen to one row of the list. */
export interface PlannedRow {
  row: ImportRow;
  /** `same`: the client is already here and the row brings nothing new. `bad`: see `row.problem`. */
  status: "new" | "update" | "same" | "bad";
  /** Something the owner should know, although the row is fine. */
  remark: string;
  existing: Customer | null;
  /** Only for a client without a phone. */
  importKey: string | null;
  /** Fields to write on the client. */
  fields: Partial<Pick<Customer, "lastVisitOn" | "lastServiceId" | "birthdayMd" | "notes">>;
  duePaise: number;
  pack: { plan: Pack; sessionsLeft: number; expiresOn: string } | null;
}

const lower = (s: string) => s.trim().toLowerCase();
const keyOf = (row: ImportRow) => createHash("sha256").update(nameOnlyKey(row)).digest("hex").slice(0, 32);

interface Book {
  byPhone: Map<string, Customer>;
  byKey: Map<string, Customer>;
  owing: Set<string>;
  /** "client id:package id". A cancelled package is left out, so a wrong row can be cancelled and brought in again. */
  packs: Set<string>;
  plans: Pack[];
  menu: { id: string; name: string }[];
}

async function loadBook(conn: Conn, orgId: string): Promise<Book> {
  const [clients, dues, owned, plans, menu] = await Promise.all([
    conn.select().from(customers).where(eq(customers.orgId, orgId)),
    conn.selectDistinct({ id: duesLedger.customerId }).from(duesLedger).where(eq(duesLedger.orgId, orgId)),
    conn.select({ customerId: customerPackages.customerId, packageId: customerPackages.packageId }).from(customerPackages).where(and(eq(customerPackages.orgId, orgId), isNull(customerPackages.voidedAt))),
    conn.select().from(packages).where(eq(packages.orgId, orgId)),
    conn.select({ id: services.id, name: services.name }).from(services).where(eq(services.orgId, orgId)),
  ]);
  return {
    byPhone: new Map(clients.map((c) => [c.phone, c])),
    byKey: new Map(clients.flatMap((c) => (c.importKey ? [[c.importKey, c] as const] : []))),
    owing: new Set(dues.map((d) => d.id)),
    packs: new Set(owned.map((o) => `${o.customerId}:${o.packageId}`)),
    plans,
    menu,
  };
}

/** One client may stand in the list twice. The first row stays; later ones fill its blanks and are shown as "same". */
function joinRepeats(rows: readonly ImportRow[]): { row: ImportRow; repeatOf: number | null }[] {
  const firstAt = new Map<string, number>();
  const out: { row: ImportRow; repeatOf: number | null }[] = [];
  for (const row of rows) {
    const id = row.problem ? null : row.phone ?? nameOnlyKey(row);
    const first = id === null ? undefined : firstAt.get(id);
    if (id !== null && first === undefined) firstAt.set(id, out.length);
    if (first === undefined) {
      out.push({ row, repeatOf: null });
    } else if (row.duePaise > 0 || row.pack) {
      // Adding up money from two rows would be a guess.
      out.push({ row: { ...row, problem: `Same client as row ${out[first].row.line}. Put the dues and the package in one row` }, repeatOf: null });
    } else {
      const line = out[first].row.line;
      out[first] = { ...out[first], row: mergeRows(out[first].row, row) };
      out.push({ row, repeatOf: line });
    }
  }
  return out;
}

function planRow(row: ImportRow, book: Book): PlannedRow {
  const blank = { row, remark: "", existing: null, importKey: null, fields: {}, duePaise: 0, pack: null };
  if (row.problem) return { ...blank, status: "bad" };
  const plan = row.pack ? book.plans.find((p) => lower(p.name) === lower(row.pack!.name)) : undefined;
  if (row.pack && !plan) return { ...blank, status: "bad", row: { ...row, problem: `There is no package "${row.pack.name}". Add it in Packages first` } };
  if (row.pack && plan && row.pack.sessionsLeft > plan.sessions) return { ...blank, status: "bad", row: { ...row, problem: `"${plan.name}" has only ${plan.sessions} sessions` } };

  const importKey = row.phone ? null : keyOf(row);
  const existing = (row.phone ? book.byPhone.get(row.phone) : book.byKey.get(importKey!)) ?? null;
  const service = row.lastService ? book.menu.find((m) => lower(m.name) === lower(row.lastService)) : undefined;
  const notes = [row.notes, row.lastService && !service ? `Last service: ${row.lastService}` : ""].filter(Boolean).join("\n").slice(0, 2000);
  // Only blanks are filled. What the shop already wrote stays.
  const fields: PlannedRow["fields"] = {
    ...(row.lastVisitOn && !existing?.lastVisitOn ? { lastVisitOn: row.lastVisitOn } : {}),
    ...(service && !existing?.lastServiceId ? { lastServiceId: service.id } : {}),
    ...(row.birthdayMd && !existing?.birthdayMd ? { birthdayMd: row.birthdayMd } : {}),
    ...(notes && !existing?.notes ? { notes } : {}),
  };
  const hasDues = existing !== null && book.owing.has(existing.id);
  const hasPack = existing !== null && plan !== undefined && book.packs.has(`${existing.id}:${plan.id}`);
  const duePaise = hasDues ? 0 : row.duePaise;
  const pack = row.pack && plan && !hasPack ? { plan, sessionsLeft: row.pack.sessionsLeft, expiresOn: row.pack.expiresOn } : null;
  const remark = [
    existing && lower(existing.name) !== lower(row.name) && !(row.phone && row.name === nameFromPhone(row.phone)) ? `Saved here as ${existing.name}. That name stays` : "",
    hasDues && row.duePaise > 0 ? "Already has dues here, so the dues in this row are not added" : "",
    hasPack ? "Already has this package here" : "",
  ].filter(Boolean).join(". ");
  const isNews = Object.keys(fields).length > 0 || duePaise > 0 || pack !== null;
  return { row, status: existing ? (isNews ? "update" : "same") : "new", remark, existing, importKey, fields, duePaise, pack };
}

/** Compare the list with the clients of this shop. Saves nothing. */
export async function planImport(conn: Conn, orgId: string, rows: readonly ImportRow[]): Promise<PlannedRow[]> {
  const book = await loadBook(conn, orgId);
  return joinRepeats(rows).map(({ row, repeatOf }) =>
    repeatOf === null ? planRow(row, book) : { row, status: "same", remark: `Same client as row ${repeatOf}`, existing: null, importKey: null, fields: {}, duePaise: 0, pack: null },
  );
}

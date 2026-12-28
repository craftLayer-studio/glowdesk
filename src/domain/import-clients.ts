import type { Paise } from "./money";
import { readAmount, readBirthday, readDate, readPhone } from "./sheet";

/** At most this many clients in one go. A bigger list is split by the owner. */
export const MAX_IMPORT_ROWS = 2_000;
/** Undo is offered for this long (estimate). */
export const IMPORT_UNDO_DAYS = 7;
/** ₹1,00,000. A bigger due is a typing mistake. */
const MAX_DUE_PAISE = 10_000_000;

export const IMPORT_FIELDS = ["name", "lastName", "phone", "lastVisit", "lastService", "birthday", "due", "packageName", "sessionsLeft", "packageExpiry", "notes"] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number];
export const IMPORT_FIELD_LABEL: Record<ImportField, string> = {
  name: "Name",
  lastName: "Last name",
  phone: "Phone",
  lastVisit: "Last visit",
  lastService: "Last service",
  birthday: "Birthday",
  due: "Dues (₹)",
  packageName: "Package",
  sessionsLeft: "Sessions left",
  packageExpiry: "Package valid till",
  notes: "Notes",
};

/** Column number per field. A field without a column is left out. */
export type ColumnMap = Partial<Record<ImportField, number>>;

/** Header words, in small letters without signs. The first match wins. */
const HEADER_NAMES: Record<ImportField, readonly string[]> = {
  name: ["name", "first name", "given name", "client", "client name", "customer", "customer name", "full name", "naam", "नाम"],
  lastName: ["last name", "surname", "family name"],
  phone: ["phone", "mobile", "mobile phone", "mobile number", "mobile no", "phone number", "phone no", "whatsapp", "whatsapp number", "contact", "contact number", "contact no", "number", "phone 1 value", "मोबाइल", "फोन"],
  lastVisit: ["last visit", "last appointment", "last visit date", "visit date", "date"],
  lastService: ["service", "last service"],
  birthday: ["birthday", "dob", "date of birth", "birth date"],
  due: ["due", "due amount", "dues", "balance", "udhaar", "udhar", "baki", "pending", "उधार", "बाकी"],
  packageName: ["package", "package name"],
  sessionsLeft: ["sessions left", "sessions", "session left"],
  packageExpiry: ["package expiry", "expiry", "package valid till", "valid till"],
  notes: ["notes", "note", "client notes", "remarks", "remark"],
};

const plainHeader = (h: string) => h.toLowerCase().replace(/[_\-.:()₹]/g, " ").replace(/\s+/g, " ").trim();

/** Which column is what, from the first row. Without a header: guess from the cells, so a plain list of names and numbers also works. */
export function guessColumns(grid: readonly (readonly string[])[]): { hasHeader: boolean; columns: ColumnMap } {
  const header = (grid[0] ?? []).map(plainHeader);
  const named: ColumnMap = {};
  for (const field of IMPORT_FIELDS) {
    const index = HEADER_NAMES[field].map((n) => header.indexOf(n)).find((i) => i >= 0);
    if (index !== undefined) named[field] = index;
  }
  if (Object.keys(named).length > 0) return { hasHeader: true, columns: named };
  const sample = grid.slice(0, 20);
  const width = Math.max(0, ...sample.map((r) => r.length));
  const share = (col: number, test: (cell: string) => boolean) => sample.filter((r) => test(r[col] ?? "")).length / Math.max(1, sample.length);
  const cols = Array.from({ length: width }, (_, i) => i);
  const isPhone = (c: string) => {
    const read = readPhone(c);
    return "phone" in read && read.phone !== null;
  };
  const phone = cols.find((i) => share(i, isPhone) >= 0.5);
  const name = cols.find((i) => i !== phone && share(i, (c) => /\p{L}{2}/u.test(c)) >= 0.5);
  return { hasHeader: false, columns: { ...(name !== undefined ? { name } : {}), ...(phone !== undefined ? { phone } : {}) } };
}

/** One client from the list, checked. A row with a problem is never saved. */
export interface ImportRow {
  /** Row number in the sheet, header included, as the person sees it. */
  line: number;
  name: string;
  phone: string | null;
  /** "YYYY-MM-DD". */
  lastVisitOn: string | null;
  lastService: string;
  /** "MM-DD". */
  birthdayMd: string | null;
  duePaise: Paise;
  pack: { name: string; sessionsLeft: number; expiresOn: string } | null;
  notes: string;
  problem: string | null;
}

const MAX_NOTE = 500;

/** For a row with only a phone number, as people paste it from a chat. */
export const nameFromPhone = (phone: string) => `Client ${phone.slice(-4)}`;

function readPack(cell: (f: ImportField) => string, today: string): { pack: ImportRow["pack"] } | { problem: string } {
  const [name, sessions, expiry] = [cell("packageName"), cell("sessionsLeft"), cell("packageExpiry")];
  if (!name && !sessions && !expiry) return { pack: null };
  if (!name || !sessions || !expiry) return { problem: "A package needs its name, the sessions left and the last day, all three" };
  const expiresOn = readDate(expiry);
  if (!expiresOn) return { problem: `"${expiry}" is not a date. Write it like 5/1/2027` };
  if (expiresOn < today) return { problem: "This package is no longer valid" };
  if (!/^\d{1,3}$/.test(sessions) || Number(sessions) === 0) return { problem: "Sessions left must be a whole number above 0" };
  return { pack: { name, sessionsLeft: Number(sessions), expiresOn } };
}

/** Check one row. `today` is the IST date. */
function readRow(cells: readonly string[], line: number, columns: ColumnMap, today: string): ImportRow {
  const cell = (f: ImportField) => (columns[f] === undefined ? "" : (cells[columns[f]] ?? "").trim());
  const typedName = [cell("name"), cell("lastName")].filter(Boolean).join(" ").replace(/\s+/g, " ");
  const phoneCell = readPhone(cell("phone"));
  const phone = "phone" in phoneCell ? phoneCell.phone : null;
  const others = "phone" in phoneCell ? phoneCell.others : [];
  const name = typedName || (phone ? nameFromPhone(phone) : "");
  const lastVisitOn = cell("lastVisit") ? readDate(cell("lastVisit")) : null;
  const birthdayMd = cell("birthday") ? readBirthday(cell("birthday")) : null;
  const due = cell("due") ? readAmount(cell("due")) : 0;
  const pack = readPack(cell, today);
  const notes = [cell("notes"), others.length > 0 ? `Other phone: ${others.join(", ")}` : ""].filter(Boolean).join("\n");
  const problems: (string | false)[] = [
    "problem" in phoneCell && phoneCell.problem,
    !name && "No name and no phone number",
    name.length > 0 && (name.length < 2 || name.length > 60) && "The name must have 2 to 60 letters",
    cell("lastVisit") !== "" && lastVisitOn === null && `"${cell("lastVisit")}" is not a date. Write it like 5/1/2027`,
    lastVisitOn !== null && lastVisitOn > today && "The last visit is in the future",
    cell("birthday") !== "" && birthdayMd === null && `"${cell("birthday")}" is not a birthday. Write it like 5/1`,
    due === null && `"${cell("due")}" is not an amount. Write it like 500`,
    due !== null && due > MAX_DUE_PAISE && "Dues above ₹1,00,000 look like a typing mistake",
    due !== null && due > 0 && phone === null && "Dues need a phone number",
    "problem" in pack && pack.problem,
    notes.length > MAX_NOTE && `Notes can have ${MAX_NOTE} letters`,
  ];
  return {
    line,
    name,
    phone,
    lastVisitOn,
    lastService: cell("lastService"),
    birthdayMd,
    duePaise: due ?? 0,
    pack: "pack" in pack ? pack.pack : null,
    notes,
    problem: problems.find((p): p is string => typeof p === "string") ?? null,
  };
}

/** All rows of the sheet, checked one by one. */
export function readRows(grid: readonly (readonly string[])[], hasHeader: boolean, columns: ColumnMap, today: string): ImportRow[] {
  return grid.map((cells, i) => ({ cells, line: i + 1 })).slice(hasHeader ? 1 : 0).map(({ cells, line }) => readRow(cells, line, columns, today));
}

/** Without a phone, two rows are the same client only when everything on them is the same. */
export function nameOnlyKey(row: Pick<ImportRow, "name" | "lastVisitOn" | "birthdayMd" | "lastService" | "notes">): string {
  return JSON.stringify([row.name.toLowerCase(), row.lastVisitOn, row.birthdayMd, row.lastService.toLowerCase(), row.notes]);
}

/** One client who stands in the list twice: the first row keeps its name, the second fills what is empty. */
export function mergeRows(first: ImportRow, second: ImportRow): ImportRow {
  const [older, newer] = [first.lastVisitOn, second.lastVisitOn].sort((a, b) => (a ?? "").localeCompare(b ?? ""));
  return {
    ...first,
    lastVisitOn: newer ?? older,
    lastService: first.lastService || second.lastService,
    birthdayMd: first.birthdayMd ?? second.birthdayMd,
    notes: first.notes || second.notes,
  };
}

/** The rows that were not saved, as the person typed them, with the reason in the last column. Can be corrected and imported again. */
export function badRows(grid: readonly (readonly string[])[], hasHeader: boolean, bad: readonly { line: number; problem: string | null }[]): string[][] {
  const width = Math.max(0, ...grid.map((r) => r.length));
  const full = (cells: readonly string[]) => Array.from({ length: width }, (_, i) => cells[i] ?? "");
  const header = hasHeader ? [[...full(grid[0] ?? []), "Problem"]] : [];
  return [...header, ...bad.map((b) => [...full(grid[b.line - 1] ?? []), b.problem ?? ""])];
}

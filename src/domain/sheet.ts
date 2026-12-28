import { toE164India } from "./phone";
import type { Paise } from "./money";

/** Reading what a person pastes or uploads: tables, contact files, and Indian phones, dates and amounts as they are typed. */

/** A leading ' is how Excel, and our own CSV files, mark text that looks like a formula. */
const cleanCell = (cell: string) => cell.replace(/^\uFEFF/, "").trim().replace(/^'(?=[=+\-@])/, "");

const DELIMITERS = ["\t", ";", ","] as const;

/** The separator that the first line uses most, outside quotes. Cells copied from Excel or Sheets are separated by tabs. */
function delimiterOf(text: string): string {
  const firstLine = text.replace(/"[^"]*"/g, "").split(/\r?\n/).find((l) => l.trim() !== "") ?? "";
  const counts = DELIMITERS.map((d) => ({ d, n: firstLine.split(d).length - 1 }));
  return counts.reduce((best, c) => (c.n > best.n ? c : best)).d;
}

/** CSV text or pasted cells to rows. Knows quotes, doubled quotes and line breaks inside quotes. Empty lines are dropped. */
export function parseTable(text: string): string[][] {
  const delimiter = delimiterOf(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let isQuoted = false;
  const endRow = () => {
    row.push(cleanCell(cell));
    cell = "";
    if (row.some((c) => c !== "")) rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (isQuoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') cell += text[++i];
      else isQuoted = false;
    } else if (ch === '"' && cell.trim() === "") {
      isQuoted = true;
      cell = "";
    } else if (ch === delimiter) {
      row.push(cleanCell(cell));
      cell = "";
    } else if (ch === "\n") {
      endRow();
    } else if (ch !== "\r") {
      cell += ch;
    }
  }
  endRow();
  return splitChatLines(rows);
}

/** "Neha Sharma 98765 43210", one client per line as people write it in a chat, to a name and a phone. */
function splitChatLines(rows: string[][]): string[][] {
  const split = rows.map((r) => (r.length === 1 ? /^(\D*?)[\s:=–-]*((?:\+?91[\s-]?|0)?[6-9]\d{4}[\s-]?\d{5})$/.exec(r[0]) : null));
  const isChat = split.filter((m) => m !== null && m[1] !== "").length * 2 > rows.length;
  return isChat ? rows.map((r, i) => (split[i] ? [split[i][1].trim(), split[i][2]] : r)) : rows;
}

function decodeQuotedPrintable(value: string): string {
  const bytes: number[] = [];
  for (let i = 0; i < value.length; i++) {
    const hex = value[i] === "=" ? value.slice(i + 1, i + 3) : "";
    if (/^[0-9A-F]{2}$/i.test(hex)) {
      bytes.push(parseInt(hex, 16));
      i += 2;
    } else {
      bytes.push(...new TextEncoder().encode(value[i]));
    }
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}

/** Contacts from a phone (.vcf) as a table with the columns Name, Phone and Birthday. */
export function parseVcf(text: string): string[][] {
  // Long lines are folded: the rest starts with a space, or follows a "=" in the old format.
  const lines = text.replace(/=\r?\n/g, "").replace(/\r?\n[ \t]/g, "").split(/\r?\n/);
  const rows: string[][] = [["Name", "Phone", "Birthday"]];
  let card = { full: "", parts: "", phones: [] as string[], birthday: "" };
  for (const line of lines) {
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const [property, ...params] = line.slice(0, colon).toUpperCase().split(";");
    const key = property.split(".").pop();
    const raw = line.slice(colon + 1);
    const value = (params.some((p) => p.includes("QUOTED-PRINTABLE")) ? decodeQuotedPrintable(raw) : raw).replace(/\\([,;\\])/g, "$1").trim();
    if (key === "BEGIN") card = { full: "", parts: "", phones: [], birthday: "" };
    else if (key === "FN") card.full = value;
    else if (key === "N") card.parts = value.split(";").slice(0, 2).reverse().filter(Boolean).join(" ");
    else if (key === "TEL") card.phones.push(value.replace(/^tel:/i, ""));
    else if (key === "BDAY") card.birthday = value.replace(/T.*$/, "").replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3").replace(/^--(\d{2})-?(\d{2})$/, "$2/$1");
    else if (key === "END" && (card.full || card.parts || card.phones.length > 0)) rows.push([card.full || card.parts, card.phones.join(" / "), card.birthday].map(cleanCell));
  }
  return rows;
}

export type PhoneCell = { phone: string | null; others: string[] } | { problem: string };

/** The first good number in the cell. More good numbers come back in `others`. */
export function readPhone(cell: string): PhoneCell {
  if (cell === "") return { phone: null, others: [] };
  if (/^\d(\.\d+)?E\+?\d+$/i.test(cell)) return { problem: "Excel shortened this phone number. Make the column text, then copy again" };
  // "98765 43210 / 91234 56789" is two numbers. "+91 98765 43210" is one.
  const found = cell.split(/[/,;|\n]|\bor\b/i).map((part) => toE164India(part.trim().replace(/\.0$/, ""))).filter((p): p is string => p !== null);
  const [phone, ...others] = [...new Set(found)];
  return phone ? { phone, others } : { problem: "This phone number is not right. It needs 10 digits and starts with 6, 7, 8 or 9" };
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function realDate(year: number, month: number, day: number): string | null {
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  return d.toISOString().slice(0, 10);
}

/** "5/1/2027", "05-01-27", "5.1.2027", "5 Jan 2027" or "2027-01-05" to "2027-01-05". The day comes first, as people write it in India. */
export function readDate(cell: string): string | null {
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(cell);
  if (iso) return realDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const m = /^(\d{1,2})[\s\-/.]+(\d{1,2}|[a-z]{3,9})[\s\-/.,]+(\d{4}|\d{2})$/i.exec(cell);
  if (!m) return null;
  const month = /^\d/.test(m[2]) ? Number(m[2]) : MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1;
  const year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  return month >= 1 ? realDate(year, month, Number(m[1])) : null;
}

/** Day and month of a birthday as "MM-DD". The year is dropped: nobody needs it. */
export function readBirthday(cell: string): string | null {
  // A leap year, so 29 February is a real day.
  const full = readDate(cell) ?? readDate(`${cell.replace(/[\s\-/.]+$/, "")}/2024`);
  return full?.slice(5) ?? null;
}

/** "₹1,500", "Rs. 1500/-" or "1500.50" to paise. Null when it is not an amount. */
export function readAmount(cell: string): Paise | null {
  const plain = cell.replace(/₹|\brs\.?|\binr\b/gi, "").replace(/\/-\s*$/, "").replace(/[,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(plain)) return null;
  return Math.round(Number(plain) * 100);
}

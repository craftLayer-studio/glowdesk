import type { Paise } from "./money";

export const DUE_REASONS = ["opening", "bill", "payment", "write_off", "void"] as const;
export type DueReason = (typeof DUE_REASONS)[number];

/** One line of a client's udhaar book. Plus: the client owes more. Minus: the client owes less. */
export interface DueEntry {
  id: string;
  amount: Paise;
  reason: DueReason;
  visitId: string | null;
  at: number;
}

export interface OpenDue {
  id: string;
  visitId: string | null;
  at: number;
  /** What the client owed at first. */
  amount: Paise;
  /** What is still open. */
  left: Paise;
}

/** What the client owes now. Below zero: the shop owes the client. */
export function duesBalance(entries: readonly Pick<DueEntry, "amount">[]): Paise {
  return entries.reduce((s, e) => s + e.amount, 0);
}

/**
 * The dues that are still open, oldest first. A cancelled bill takes away its own due.
 * Every other payment or write-off clears the oldest due first.
 */
export function openDues(entries: readonly DueEntry[]): OpenDue[] {
  const dues = entries.filter((e) => e.amount > 0).map((e) => ({ id: e.id, visitId: e.visitId, at: e.at, amount: e.amount, left: e.amount })).sort((a, b) => a.at - b.at);
  let pool = 0;
  for (const e of entries) {
    if (e.amount >= 0) continue;
    const own = e.reason === "void" && e.visitId ? dues.find((d) => d.visitId === e.visitId) : undefined;
    const taken = Math.min(own?.left ?? 0, -e.amount);
    if (own) own.left -= taken;
    pool += -e.amount - taken;
  }
  for (const d of dues) {
    const paid = Math.min(d.left, pool);
    d.left -= paid;
    pool -= paid;
  }
  return dues.filter((d) => d.left > 0);
}

/**
 * How much of a bill's due a write-off cleared. The client never paid that part, so cancelling the bill does not make
 * the shop owe it. Goes through the book in the order it was written; each entry clears the oldest due that was open then.
 */
export function writtenOffOf(visitId: string, entries: readonly (DueEntry & { paymentId: string | null })[]): Paise {
  const cancelled = new Set(entries.flatMap((e) => (e.reason === "void" && e.paymentId ? [e.paymentId] : [])));
  const book = entries.filter((e) => !(e.paymentId && cancelled.has(e.paymentId))).sort((a, b) => a.at - b.at);
  const dues: { visitId: string | null; left: Paise; paid: Paise; writtenOff: Paise }[] = [];
  /** Money the shop holds for the client: from a paid bill that was cancelled. */
  let credit = 0;
  for (const e of book) {
    if (e.amount > 0 && e.paymentId) {
      credit -= e.amount;
    } else if (e.amount > 0) {
      const paid = Math.min(credit, e.amount);
      credit -= paid;
      dues.push({ visitId: e.visitId, left: e.amount - paid, paid, writtenOff: 0 });
    } else if (e.reason === "void" && e.visitId) {
      for (const own of dues.filter((d) => d.visitId === e.visitId)) {
        credit += own.paid;
        Object.assign(own, { left: 0, paid: 0 });
      }
    } else {
      let pool = -e.amount;
      for (const d of dues) {
        const part = Math.min(d.left, pool);
        d.left -= part;
        pool -= part;
        if (e.reason === "write_off") d.writtenOff += part;
        else d.paid += part;
      }
      credit += pool;
    }
  }
  return dues.filter((d) => d.visitId === visitId).reduce((s, d) => s + d.writtenOff, 0);
}

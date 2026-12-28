import { describe, expect, it } from "vitest";
import { duesBalance, openDues, writtenOffOf, type DueEntry } from "./dues";

const e = (id: string, at: number, amount: number, reason: DueEntry["reason"], visitId: string | null = null): DueEntry => ({ id, at, amount, reason, visitId });

describe("dues", () => {
  it("clears the oldest due first", () => {
    const book = [e("b", 2, 30_000, "bill", "v2"), e("a", 1, 20_000, "opening"), e("p", 3, -25_000, "payment")];
    expect(duesBalance(book)).toBe(25_000);
    expect(openDues(book).map((d) => [d.id, d.left])).toEqual([["b", 25_000]]);
  });
  it("takes a cancelled bill off its own due, not off the oldest", () => {
    const book = [e("a", 1, 20_000, "bill", "v1"), e("b", 2, 30_000, "bill", "v2"), e("x", 3, -30_000, "void", "v2")];
    expect(openDues(book).map((d) => [d.id, d.left])).toEqual([["a", 20_000]]);
  });
  it("shows money the shop owes when a paid due is cancelled, and uses it for the next due", () => {
    const book = [e("a", 1, 20_000, "bill", "v1"), e("p", 2, -20_000, "payment"), e("x", 3, -20_000, "void", "v1")];
    expect(duesBalance(book)).toBe(-20_000);
    expect(openDues(book)).toEqual([]);
    const next = [...book, e("c", 4, 25_000, "bill", "v3")];
    expect(duesBalance(next)).toBe(5_000);
    expect(openDues(next).map((d) => [d.id, d.left])).toEqual([["c", 5_000]]);
  });
  it("counts a write-off like a payment", () => {
    expect(openDues([e("a", 1, 20_000, "bill", "v1"), e("w", 2, -20_000, "write_off")])).toEqual([]);
  });
});

describe("the part of a bill that was written off", () => {
  const paid = (id: string, at: number, amount: number, reason: DueEntry["reason"], paymentId: string) => ({ ...e(id, at, amount, reason), paymentId });
  const plain = (...entry: Parameters<typeof e>) => ({ ...e(...entry), paymentId: null });

  it("is what the client did not pay", () => {
    const book = [plain("a", 1, 30_000, "bill", "v1"), paid("p", 2, -10_000, "payment", "p1"), plain("w", 3, -20_000, "write_off")];
    expect(writtenOffOf("v1", book)).toBe(20_000);
  });
  it("belongs to the due that was open at that time, not to an older bill that was paid", () => {
    const book = [plain("a", 1, 30_000, "bill", "v1"), paid("p", 2, -30_000, "payment", "p1"), plain("b", 3, 20_000, "bill", "v2"), plain("w", 4, -20_000, "write_off")];
    expect([writtenOffOf("v1", book), writtenOffOf("v2", book)]).toEqual([0, 20_000]);
  });
  it("does not count a payment that was cancelled", () => {
    const book = [plain("a", 1, 30_000, "bill", "v1"), paid("p", 2, -30_000, "payment", "p1"), paid("x", 3, 30_000, "void", "p1"), plain("w", 4, -30_000, "write_off")];
    expect(writtenOffOf("v1", book)).toBe(30_000);
  });
  it("uses money from a cancelled bill first", () => {
    const book = [plain("a", 1, 30_000, "bill", "v1"), paid("p", 2, -30_000, "payment", "p1"), plain("x", 3, -30_000, "void", "v1"), plain("b", 4, 50_000, "bill", "v2"), plain("w", 5, -20_000, "write_off")];
    expect(writtenOffOf("v2", book)).toBe(20_000);
  });
});

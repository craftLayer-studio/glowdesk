import { describe, expect, it } from "vitest";
import { BillError, isWithinDiscountLimit, priceVisit } from "./bill";

const rule = { type: "percent" as const, serviceValue: 30, packagePercent: 5 };
const cut = { serviceId: "cut", name: "Haircut", price: 40_000, commissionOverridePercent: null };
const facial = { serviceId: "facial", name: "Facial", price: 120_000, commissionOverridePercent: 20 };
const now = 1_000;

describe("priceVisit", () => {
  it("adds GST on the taxable amount and computes commission pre-tax", () => {
    const bill = priceVisit({ services: [cut, facial], packages: [], membership: null, gstPercent: 18, rule, now });
    expect(bill.subtotal).toBe(160_000);
    expect(bill.gst).toBe(28_800);
    expect(bill.total).toBe(188_800);
    expect(bill.commission).toBe(12_000 + 24_000);
  });
  it("uses a package session before a membership discount", () => {
    const bill = priceVisit({
      services: [facial, cut],
      packages: [{ id: "p1", serviceId: "facial", sessionsLeft: 1, expiresAt: 9_999, sessionValue: 100_000 }],
      membership: { id: "m1", discountPercent: 10, walletBalance: 0, expiresAt: 9_999 },
      gstPercent: 0,
      rule,
      now,
    });
    expect(bill.lines[0].net).toBe(0);
    expect(bill.lines[0].customerPackageId).toBe("p1");
    expect(bill.lines[0].commission).toBe(20_000);
    expect(bill.lines[1].net).toBe(36_000);
    expect(bill.total).toBe(36_000);
    expect(bill.packageUses).toEqual({ p1: 1 });
  });
  it("ignores expired packages and memberships", () => {
    const bill = priceVisit({
      services: [facial],
      packages: [{ id: "p1", serviceId: "facial", sessionsLeft: 3, expiresAt: 500, sessionValue: 1 }],
      membership: { id: "m1", discountPercent: 10, walletBalance: 0, expiresAt: 500 },
      gstPercent: 0,
      rule,
      now,
    });
    expect(bill.total).toBe(120_000);
  });
  it("needs at least one service", () => {
    expect(() => priceVisit({ services: [], packages: [], membership: null, gstPercent: 0, rule, now })).toThrow(BillError);
  });
  it("uses the package that ends first, and never more sessions than are left", () => {
    const pack = (id: string, expiresAt: number) => ({ id, serviceId: "facial", sessionsLeft: 1, expiresAt, sessionValue: 100_000 });
    const bill = priceVisit({ services: [facial, facial, facial], packages: [pack("late", 9_999), pack("soon", 5_000)], membership: null, gstPercent: 0, rule, now });
    expect(bill.lines.map((l) => l.customerPackageId)).toEqual(["soon", "late", null]);
    expect(bill.packageUses).toEqual({ soon: 1, late: 1 });
    expect(bill.total).toBe(120_000);
  });
  it("takes the manual discount after the membership and before tax and commission", () => {
    const membership = { id: "m1", discountPercent: 10, walletBalance: 0, expiresAt: 9_999 };
    const bill = priceVisit({ services: [cut, facial], packages: [], membership, manualDiscount: { kind: "percent", percent: 10 }, gstPercent: 5, rule, now });
    expect(bill.manualDiscount).toBe(14_400);
    expect(bill.discount).toBe(16_000 + 14_400);
    expect(bill.taxable).toBe(129_600);
    expect(bill.gst).toBe(6_480);
    expect(bill.lines.map((l) => l.net)).toEqual([32_400, 97_200]);
    expect(bill.commission).toBe(9_720 + 19_440);
    expect(isWithinDiscountLimit(bill, 10)).toBe(true);
    expect(isWithinDiscountLimit(bill, 9)).toBe(false);
  });
  it("shares a rupee discount to the last paisa and refuses more than the bill", () => {
    const three = [cut, cut, cut];
    const bill = priceVisit({ services: three, packages: [], membership: null, manualDiscount: { kind: "amount", paise: 10_000 }, gstPercent: 0, rule, now });
    expect(bill.lines.reduce((s, l) => s + l.net, 0)).toBe(110_000);
    expect(bill.total).toBe(110_000);
    expect(() => priceVisit({ services: [cut], packages: [], membership: null, manualDiscount: { kind: "amount", paise: 40_001 }, gstPercent: 0, rule, now })).toThrow(BillError);
  });
  it("pays each barber by their own rule", () => {
    const bill = priceVisit({ services: [cut, { ...cut, stylistId: "s2", rule: { type: "percent", serviceValue: 50, packagePercent: 0 } }], packages: [], membership: null, gstPercent: 0, rule, now });
    expect(bill.lines.map((l) => [l.stylistId, l.commission])).toEqual([[null, 12_000], ["s2", 20_000]]);
  });
});

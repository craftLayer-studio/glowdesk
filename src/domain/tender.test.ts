import { describe, expect, it } from "vitest";
import { BillError } from "./bill";
import { checkTender, singlePayment, tenderText, type PaymentPart } from "./tender";

const pay = (method: PaymentPart["method"], amountPaise: number, upiRefLast4?: string): PaymentPart => ({ method, amountPaise, upiRefLast4 });
const check = (total: number, payments: PaymentPart[], duePaise = 0, walletBalance: number | null = null) => () => checkTender({ total, payments, duePaise, walletBalance });

describe("checkTender", () => {
  it("accepts cash plus UPI that add up to the bill", () => {
    expect(check(50_000, [pay("cash", 20_000), pay("upi", 30_000, "4821")])).not.toThrow();
    expect(check(50_000, [pay("cash", 30_000)], 20_000)).not.toThrow();
    expect(check(50_000, [], 50_000)).not.toThrow();
    expect(check(0, [])).not.toThrow();
  });
  it("refuses a sum that is not the bill, and says both amounts", () => {
    expect(check(50_000, [pay("cash", 20_000), pay("upi", 20_000)])).toThrow("The payments add up to ₹400, but the bill is ₹500");
    expect(check(50_000, [pay("cash", 40_000)], 20_000)).toThrow(BillError);
  });
  it("takes 1 to 4 payments of whole paise above zero", () => {
    expect(check(50_000, Array.from({ length: 5 }, () => pay("cash", 10_000)))).toThrow(/at most 4/);
    expect(check(50_000, [pay("cash", 60_000), pay("upi", -10_000)])).toThrow(BillError);
    expect(check(50_000, [pay("cash", 50_000.5)])).toThrow(BillError);
    expect(check(50_000, [pay("cash", 60_000)], -10_000)).toThrow(BillError);
    expect(check(50_000, [pay("upi", 50_000, "12a4")])).toThrow(/last 4 digits/);
  });
  it("lets the wallet pay a part, but never more than it holds", () => {
    expect(check(50_000, [pay("wallet", 20_000), pay("cash", 30_000)], 0, 20_000)).not.toThrow();
    expect(check(50_000, singlePayment("wallet", 50_000), 0, 50_000)).not.toThrow();
    expect(check(50_000, singlePayment("wallet", 50_000), 0, 49_999)).toThrow(BillError);
    expect(check(50_000, singlePayment("wallet", 50_000), 0, null)).toThrow("Client has no active membership wallet");
  });
});

describe("tenderText", () => {
  it("says how the bill was paid in plain words", () => {
    expect(tenderText(singlePayment("upi", 30_000), 0)).toBe("paid by UPI");
    expect(tenderText([pay("cash", 20_000), pay("upi", 30_000)], 0)).toBe("₹200 cash + ₹300 UPI");
    expect(tenderText([pay("cash", 30_000)], 20_000)).toBe("₹300 cash, ₹200 to pay later");
    expect(tenderText([], 20_000)).toBe("₹200 to pay later");
    expect(tenderText([], 0)).toBe("nothing to pay");
  });
});

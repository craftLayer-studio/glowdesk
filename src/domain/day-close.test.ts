import { describe, expect, it } from "vitest";
import { byMethod, cashBook, closeText, differenceText, expectedCash, needsNote, toCsv, type DayTotals, type MoneyIn, type MoneyOut } from ".";

const bill = (amount: number, method: MoneyIn["method"] = "cash"): MoneyIn => ({ kind: "bill", method, amount });
const out = (kind: MoneyOut["kind"], amount: number, method: MoneyOut["method"] = "cash"): MoneyOut => ({ kind, method, amount });

describe("expected cash", () => {
  it("is float + cash in - cash out: ₹500, bills ₹3,200, expense ₹150, advance ₹1,000 give ₹2,550", () => {
    const book = cashBook([bill(200_000), bill(120_000), bill(90_000, "upi")], [out("expense", 15_000), out("advance", 100_000)]);
    expect(expectedCash(50_000, book)).toBe(255_000);
  });

  it("counts plan sales and dues, takes off refunds, pay and tips, and ignores UPI, card and wallet", () => {
    const book = cashBook(
      [{ kind: "plan_sale", method: "cash", amount: 60_000 }, { kind: "due", method: "cash", amount: 20_000 }, bill(30_000), bill(-30_000), bill(50_000, "card"), bill(40_000, "wallet")],
      [out("pay", 10_000), out("tip", 5_000), out("expense", 7_000, "upi")],
    );
    expect(book).toEqual({ bills: 30_000, planSales: 60_000, dues: 20_000, givenBack: 30_000, expenses: 0, staff: 10_000, tips: 5_000 });
    expect(expectedCash(0, book)).toBe(65_000);
  });

  it("lets a correction take an expense back out", () => {
    expect(expectedCash(0, cashBook([], [out("expense", 150_000), out("expense", -150_000), out("expense", 15_000)]))).toBe(-15_000);
  });
});

describe("the count", () => {
  it("needs a note only above ₹100, short or over", () => {
    expect([needsNote(10_000), needsNote(-10_000), needsNote(10_001), needsNote(-15_000)]).toEqual([false, false, true, true]);
    expect([differenceText(0), differenceText(-15_000), differenceText(2_000)]).toEqual(["The cash matches", "₹150 is missing", "₹20 too much"]);
  });

  it("keeps money received and money given back apart", () => {
    const { received, givenBack } = byMethod([bill(30_000, "upi"), bill(-30_000, "upi"), bill(10_000)]);
    expect([received.upi, givenBack.upi, received.cash]).toEqual([30_000, 30_000, 10_000]);
  });
});

describe("the text for the owner", () => {
  const totals: DayTotals = {
    cash: { bills: 320_000, planSales: 0, dues: 0, givenBack: 0, expenses: 15_000, staff: 100_000, tips: 0 },
    received: { cash: 320_000, upi: 90_000, card: 0, wallet: 0 },
    givenBack: { cash: 0, upi: 0, card: 0, wallet: 0 },
    tips: { upi: 5_000, card: 0 },
    bills: { count: 9, totalPaise: 410_000 },
    cancelled: { count: 0, totalPaise: 0 },
    discountPaise: 0,
    dues: { given: 0, collected: 0, writtenOff: 0 },
    barbers: [],
    waiting: { count: 0, totalPaise: 0 },
  };
  it("says what came in, what must be there and what is missing", () => {
    const text = closeText({ shopName: "Test Shop", at: Date.parse("2027-01-05T15:30:00Z"), expected: 255_000, counted: 240_000, note: "Gave change twice", totals });
    expect(text).toContain("Test Shop, day close 5 Jan 2027");
    expect(text).toContain("Bills: 9, ₹4,100");
    expect(text).toContain("Cash ₹3,200, UPI ₹950, card ₹0");
    expect(text).toContain("expected ₹2,550, counted ₹2,400. ₹150 is missing.");
    expect(text).toContain("Note: Gave change twice");
    expect(text).not.toContain("Cancelled");
  });
});

describe("CSV", () => {
  it("quotes commas and quotes, and stops text from becoming a formula", () => {
    expect(toCsv([["Note", "₹"], ['He said "ok", fine', 150.5], ["=1+1", -150], ["-5", null], ["@x", 0], ["+91 98", 1]])).toBe(
      '\uFEFFNote,₹\r\n"He said ""ok"", fine",150.5\r\n\'=1+1,-150\r\n\'-5,\r\n\'@x,0\r\n\'+91 98,1\r\n',
    );
  });
});

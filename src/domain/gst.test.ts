import { describe, expect, it } from "vitest";
import { priceVisit } from "./bill";
import { billHeading, isValidGstin, SALON_SERVICE_GST_PERCENT, serviceGstPercent } from "./gst";

const GSTIN = "27AAPFU0939F1ZV";

describe("GSTIN", () => {
  it("checks the 15-character format and the check digit", () => {
    expect(isValidGstin(GSTIN)).toBe(true);
    expect(isValidGstin(" 27aapfu0939f1zv ")).toBe(true);
    expect(isValidGstin("27AAPFU0939F1ZW")).toBe(false);
    expect(isValidGstin("23ABCDE1234F1Z5 (demo)")).toBe(false);
    expect(isValidGstin("")).toBe(false);
  });
});

describe("GST on salon services", () => {
  it("is 5% with a valid GSTIN and 0 without one", () => {
    expect(SALON_SERVICE_GST_PERCENT).toBe(5);
    expect(serviceGstPercent(GSTIN)).toBe(5);
    expect(serviceGstPercent("")).toBe(0);
    expect(serviceGstPercent("not a gstin")).toBe(0);
  });
  it("heads the bill by registration", () => {
    expect(billHeading(GSTIN)).toBe("Tax invoice");
    expect(billHeading("")).toBe("Bill");
  });
  it("charges ₹300 without a GSTIN and ₹315 with one, for a ₹300 haircut", () => {
    const visit = {
      services: [{ serviceId: "cut", name: "Haircut", price: 30_000, commissionOverridePercent: null }],
      packages: [],
      membership: null,
      rule: { type: "percent" as const, serviceValue: 30, packagePercent: 5 },
      method: "cash" as const,
      now: 1,
    };
    expect(priceVisit({ ...visit, gstPercent: serviceGstPercent("") })).toMatchObject({ gst: 0, total: 30_000, commission: 9_000 });
    expect(priceVisit({ ...visit, gstPercent: serviceGstPercent(GSTIN) })).toMatchObject({ gst: 1_500, total: 31_500, commission: 9_000 });
  });
});

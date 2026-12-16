import { describe, expect, it } from "vitest";
import { invoiceLineBasis, sortInvoiceLines } from "./invoice-line";

describe("sortInvoiceLines — mirrors OCEAN_LINE_ORDER_SQL", () => {
  it("puts the fee lines with insurance, before duty/OPT/VAT, admin fee before brokerage", () => {
    const lines = [
      { lineType: "duty", sortOrder: 4, label: "duty" },
      { lineType: "fee", sortOrder: 10, label: "brokerage" },
      { lineType: "freight", sortOrder: 1, label: "freight" },
      { lineType: "vat", sortOrder: 6, label: "vat" },
      { lineType: "fee", sortOrder: 9, label: "admin fee" },
      { lineType: "insurance", sortOrder: 3, label: "insurance" },
      { lineType: "fuel", sortOrder: 2, label: "fuel" },
    ];
    expect(sortInvoiceLines(lines).map((l) => l.label)).toEqual([
      "freight",
      "fuel",
      "insurance",
      "admin fee",
      "brokerage",
      "duty",
      "vat",
    ]);
  });

  it("leaves every other line in its own sort_order, untouched", () => {
    const lines = [
      { lineType: "other", sortOrder: 20, label: "owner credit" },
      { lineType: "adjustment", sortOrder: 7, label: "waiver" },
    ];
    expect(sortInvoiceLines(lines).map((l) => l.label)).toEqual(["waiver", "owner credit"]);
  });

  it("does not mutate the input array", () => {
    const lines = [{ lineType: "fee", sortOrder: 10 }, { lineType: "freight", sortOrder: 1 }];
    const copy = [...lines];
    sortInvoiceLines(lines);
    expect(lines).toEqual(copy);
  });
});

describe("invoiceLineBasis — a fee line prints its stored basis, never re-multiplied", () => {
  it("shows the stored basis text as is", () => {
    const b = invoiceLineBasis({
      qty: 4,
      unit: "package",
      rate: 3,
      basis: "4 packages × US$3.00 (3–5 package rate)",
      lineType: "fee",
      currency: "USD",
    });
    expect(b).toEqual({ main: "4 packages × US$3.00 (3–5 package rate)", note: null });
  });

  it("is not treated as a customs line (no basis swallowed as 'as assessed')", () => {
    const b = invoiceLineBasis({
      qty: 1,
      unit: "package",
      rate: 5,
      basis: null,
      lineType: "fee",
      currency: "USD",
    });
    // No stored basis and qty/rate present: falls back to the qty × rate
    // wording (never the customs-only "basis alone" branch).
    expect(b.main).toBe("1 package × US$5.00");
  });
});

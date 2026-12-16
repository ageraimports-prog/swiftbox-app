import { describe, expect, it } from "vitest";
import {
  DEFAULT_OCEAN_SETTINGS,
  oceanBilledLb,
  oceanFeeTier,
  oceanFeeLines,
  oceanGroupBilledLb,
  oceanShipping,
  OCEAN_LINE_ORDER_SQL,
  evenSplit,
} from "./ocean-billing-core";

const S = DEFAULT_OCEAN_SETTINGS;
const RATE = 1.39;

describe("ocean-billing-core — the required examples (freight + fees, USD)", () => {
  it("3 lb single = US$21.90 (10 lb minimum × 1.39 = 13.90 + 8 tier-1 fees)", () => {
    const r = oceanShipping({ weights: [3], consolidated: false, ratePerLb: RATE, settings: S });
    expect(r.minApplied).toBe(true);
    expect(r.billedLb).toBe(10);
    expect(r.freightUsd).toBeCloseTo(13.9, 2);
    expect(r.feesUsd).toBeCloseTo(8, 2);
    expect(r.totalUsd).toBeCloseTo(21.9, 2);
  });

  it("50 lb single = US$77.50 (69.50 + 8 tier-1 fees)", () => {
    const r = oceanShipping({ weights: [50], consolidated: false, ratePerLb: RATE, settings: S });
    expect(r.minApplied).toBe(false);
    expect(r.freightUsd).toBeCloseTo(69.5, 2);
    expect(r.totalUsd).toBeCloseTo(77.5, 2);
  });

  it("CB, 4 × 2 lb = US$37.90 (8 lb → 10 lb minimum = 13.90 + 4 × US$6 tier-2 fees)", () => {
    const r = oceanShipping({ weights: [2, 2, 2, 2], consolidated: true, ratePerLb: RATE, settings: S });
    expect(r.minApplied).toBe(true);
    expect(r.billedLb).toBe(10);
    expect(r.freightUsd).toBeCloseTo(13.9, 2);
    expect(r.feesUsd).toBeCloseTo(24, 2);
    expect(r.totalUsd).toBeCloseTo(37.9, 2);
  });

  it("CB, 6 × 10 lb = US$107.40 (60 lb × 1.39 = 83.40 + 6 × US$4 tier-3 fees)", () => {
    const r = oceanShipping({ weights: [10, 10, 10, 10, 10, 10], consolidated: true, ratePerLb: RATE, settings: S });
    expect(r.minApplied).toBe(false);
    expect(r.freightUsd).toBeCloseTo(83.4, 2);
    expect(r.feesUsd).toBeCloseTo(24, 2);
    expect(r.totalUsd).toBeCloseTo(107.4, 2);
  });
});

describe("ocean-billing-core — fee tiers", () => {
  it("1–2 packages is tier 1 (US$5 admin + US$3 brokerage)", () => {
    expect(oceanFeeTier(1, S)).toMatchObject({ tier: 1, adminPerPkg: 5, brokeragePerPkg: 3 });
    expect(oceanFeeTier(2, S)).toMatchObject({ tier: 1, adminPerPkg: 5, brokeragePerPkg: 3 });
  });
  it("3–5 packages is tier 2 (US$3 + US$3)", () => {
    expect(oceanFeeTier(3, S)).toMatchObject({ tier: 2, adminPerPkg: 3, brokeragePerPkg: 3 });
    expect(oceanFeeTier(5, S)).toMatchObject({ tier: 2, adminPerPkg: 3, brokeragePerPkg: 3 });
  });
  it("6+ packages is tier 3 (US$1 + US$3)", () => {
    expect(oceanFeeTier(6, S)).toMatchObject({ tier: 3, adminPerPkg: 1, brokeragePerPkg: 3 });
    expect(oceanFeeTier(20, S)).toMatchObject({ tier: 3, adminPerPkg: 1, brokeragePerPkg: 3 });
  });
  it("the two fee lines carry a basis and never multiply out the stored amount", () => {
    const lines = oceanFeeLines(4, S, 6.8);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ description: "Admin fee", amount: 12, basis: "4 packages × US$3.00 (3–5 package rate)" });
    expect(lines[1]).toMatchObject({ description: "Brokerage", amount: 12 });
  });
});

describe("ocean-billing-core — the minimum", () => {
  it("one package under the minimum is billed at the minimum", () => {
    expect(oceanBilledLb(3, 10)).toEqual({ billedLb: 10, minApplied: true });
    expect(oceanBilledLb(10, 10)).toEqual({ billedLb: 10, minApplied: false });
    expect(oceanBilledLb(15, 10)).toEqual({ billedLb: 15, minApplied: false });
  });
  it("a group is rounded up once, then the minimum once", () => {
    expect(oceanGroupBilledLb([2, 2, 2, 2], 10)).toMatchObject({ combinedLb: 8, roundedLb: 8, billedLb: 10, minApplied: true });
    expect(oceanGroupBilledLb([3.6, 4.1], 10)).toMatchObject({ combinedLb: 7.7, roundedLb: 8, billedLb: 10, minApplied: true });
    expect(oceanGroupBilledLb([10, 10], 10)).toMatchObject({ combinedLb: 20, roundedLb: 20, billedLb: 20, minApplied: false });
  });
});

describe("ocean-billing-core — helpers used by the calculator", () => {
  it("splits a total weight evenly across packages", () => {
    expect(evenSplit(8, 4)).toEqual([2, 2, 2, 2]);
    expect(evenSplit(10, 3)).toEqual([3.3333, 3.3333, 3.3333]);
  });
  it("the ORDER BY puts fee lines with insurance, before duty/opt/vat", () => {
    expect(OCEAN_LINE_ORDER_SQL).toContain("line_type = 'fee'");
    expect(OCEAN_LINE_ORDER_SQL).toContain("THEN 3");
  });
});

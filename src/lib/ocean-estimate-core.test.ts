import { describe, expect, it } from "vitest";
import {
  DEFAULT_OCEAN_RATE_CARD,
  oceanCalculatorQuote,
  oceanCustomsFromAirEstimate,
  oceanLandedQuote,
  oceanShippingOnlyQuote,
  parseMoneyUsd,
  parseOceanRateCard,
  type OceanRateCard,
} from "./ocean-estimate-core";
import type { Estimate } from "./estimate-core";

describe("oceanCalculatorQuote — the required examples", () => {
  it("3 lb, 1 package = US$21.90", () => {
    const q = oceanCalculatorQuote(3, 1, false);
    expect(q.minApplied).toBe(true);
    expect(q.totalUsd).toBeCloseTo(21.9, 2);
  });

  it("50 lb, 1 package = US$77.50", () => {
    const q = oceanCalculatorQuote(50, 1, false);
    expect(q.minApplied).toBe(false);
    expect(q.totalUsd).toBeCloseTo(77.5, 2);
  });

  it("4 packages, 8 lb total, Consolidated Billing ON = US$37.90", () => {
    const q = oceanCalculatorQuote(8, 4, true);
    expect(q.consolidated).toBe(true);
    expect(q.assumedEvenSplit).toBe(true);
    expect(q.minApplied).toBe(true);
    expect(q.totalUsd).toBeCloseTo(37.9, 2);
  });

  it("6 packages, 60 lb total, Consolidated Billing ON = US$107.40", () => {
    const q = oceanCalculatorQuote(60, 6, true);
    expect(q.minApplied).toBe(false);
    expect(q.totalUsd).toBeCloseTo(107.4, 2);
  });

  it("4 packages, 8 lb total, Consolidated Billing OFF = US$87.60 (each bills on its own)", () => {
    const q = oceanCalculatorQuote(8, 4, false);
    expect(q.consolidated).toBe(false);
    expect(q.minApplied).toBe(true);
    expect(q.totalUsd).toBeCloseTo(87.6, 2);
  });
});

describe("oceanCalculatorQuote — shape", () => {
  it("names the freight line and both fee lines, never multiplying a stored amount out", () => {
    const q = oceanCalculatorQuote(8, 4, true);
    expect(q.lines.map((l) => l.label)).toEqual(["Freight", "Admin fee", "Brokerage"]);
    expect(q.lines.every((l) => typeof l.basis === "string" && l.basis.length > 0)).toBe(true);
  });

  it("carries no fuel or online purchase tax line, ever", () => {
    const q = oceanCalculatorQuote(8, 4, true);
    expect(q.lines.some((l) => /fuel|purchase tax|opt/i.test(l.label))).toBe(false);
  });

  it("a single package ignores the Consolidated Billing flag (same total either way)", () => {
    const on = oceanCalculatorQuote(3, 1, true);
    const off = oceanCalculatorQuote(3, 1, false);
    expect(on.totalUsd).toBe(off.totalUsd);
  });

  it("states the even-split assumption only with more than one package", () => {
    expect(oceanCalculatorQuote(3, 1, false).assumedEvenSplit).toBe(false);
    expect(oceanCalculatorQuote(10, 2, true).assumedEvenSplit).toBe(true);
  });

  it("tier boundaries carry through to the calculator (2→3 and 5→6 packages)", () => {
    const two = oceanCalculatorQuote(20, 2, true);
    const three = oceanCalculatorQuote(30, 3, true);
    const five = oceanCalculatorQuote(50, 5, true);
    const six = oceanCalculatorQuote(60, 6, true);
    const feesOf = (q: ReturnType<typeof oceanCalculatorQuote>) => q.lines.filter((l) => l.label !== "Freight").reduce((a, l) => a + l.usd, 0);
    expect(feesOf(two)).toBeCloseTo(16, 2); // 2 × US$8
    expect(feesOf(three)).toBeCloseTo(18, 2); // 3 × US$6
    expect(feesOf(five)).toBeCloseTo(30, 2); // 5 × US$6
    expect(feesOf(six)).toBeCloseTo(24, 2); // 6 × US$4
  });
});

/* ── Full landed quotes (freight + fees + insurance + duty + VAT) ───────── */

/** The website's air answer for Cosmetics, 50 lb, US$300, Trinidad. */
const COSMETICS_AIR: Estimate = {
  category: "Cosmetics",
  weight: 50,
  chargeableWeight: 50,
  destination: "trinidad",
  total: { ttd: "TT$2,056.73", usd: "US$302.46", ttdAmount: 2056.73 },
  tobago: null,
  split: { swiftboxPct: 51, govPct: 49, note: "Duty, OPT and VAT are collected for T&T Customs & Excise and passed on in full." },
  groups: [
    {
      key: "swiftbox",
      title: "Swiftbox charges",
      subtotal: { ttd: "TT$1,036.32", usd: "US$152.40" },
      lines: [
        { label: "Air freight — 50 lb × US$2.49", note: null, ttd: "TT$846.60", usd: "US$124.50" },
        { label: "Fuel surcharge (20%)", note: null, ttd: "TT$169.32", usd: "US$24.90" },
        { label: "Insurance", note: "$1 per $100 or part · min $2 per package · max cover $500", ttd: "TT$20.40", usd: "US$3.00" },
      ],
    },
    {
      key: "government",
      title: "T&T Customs charges",
      subtotal: { ttd: "TT$1,020.41", usd: "US$150.06" },
      lines: [
        { label: "Customs duty (20%)", note: null, ttd: "TT$476.00", usd: "US$70.00" },
        { label: "Online Purchase Tax (7%)", note: null, ttd: "TT$166.60", usd: "US$24.50" },
        { label: "VAT (12.5%)", note: null, ttd: "TT$377.81", usd: "US$55.56" },
      ],
    },
  ],
  summary: "50 lb of Cosmetics, delivered to your door in Trinidad.",
  disclaimer: "Estimate only — a guide, not an invoice.",
};

/** The website's air answer for Laptops, 3 lb, US$200, Trinidad — duty-free, OPT exempt, VAT exempt. */
const LAPTOPS_AIR: Estimate = {
  category: "Laptops",
  weight: 3,
  chargeableWeight: 3,
  destination: "trinidad",
  total: { ttd: "TT$95.20", usd: "US$14.00", ttdAmount: 95.2 },
  tobago: null,
  split: { swiftboxPct: 100, govPct: 0, note: "Duty, OPT and VAT are collected for T&T Customs & Excise and passed on in full." },
  groups: [
    {
      key: "swiftbox",
      title: "Swiftbox charges",
      subtotal: { ttd: "TT$81.60", usd: "US$12.00" },
      lines: [
        { label: "Air freight — 3 lb × US$2.49", note: null, ttd: "TT$68.00", usd: "US$10.00" },
        { label: "Fuel surcharge (20%)", note: null, ttd: "TT$13.60", usd: "US$2.00" },
        { label: "Insurance", note: "$1 per $100 or part · min $2 per package · max cover $500", ttd: "TT$13.60", usd: "US$2.00" },
      ],
    },
    {
      key: "government",
      title: "T&T Customs charges",
      subtotal: { ttd: "TT$0.00", usd: "US$0.00" },
      lines: [
        { label: "Customs duty — duty free", note: null, ttd: "TT$0.00", usd: "US$0.00" },
        { label: "Online Purchase Tax — exempt", note: null, ttd: "TT$0.00", usd: "US$0.00" },
        { label: "VAT — exempt", note: null, ttd: "TT$0.00", usd: "US$0.00" },
      ],
    },
  ],
  summary: "3 lb of Laptops, delivered to your door in Trinidad.",
  disclaimer: "Estimate only — a guide, not an invoice.",
};

/** A real swiftboxtt.com/api/estimate answer, fetched 2026-12-16 (All clothing, 12 lb, US$100, Trinidad). */
const CLOTHING_12LB_AIR: Estimate = {
  category: "All clothing",
  weight: 12,
  chargeableWeight: 12,
  destination: "trinidad",
  total: { ttd: "TT$583.96", usd: "US$85.88", ttdAmount: 583.96 },
  tobago: null,
  split: { swiftboxPct: 44, govPct: 56, note: "Duty, OPT and VAT are collected for T&T Customs & Excise and passed on in full." },
  groups: [
    {
      key: "swiftbox",
      title: "Swiftbox charges",
      subtotal: { ttd: "TT$257.42", usd: "US$37.86" },
      lines: [
        { label: "Air freight — 12 lb × US$2.49", note: null, ttd: "TT$203.18", usd: "US$29.88" },
        { label: "Fuel surcharge (20%)", note: null, ttd: "TT$40.64", usd: "US$5.98" },
        { label: "Insurance", note: "$1 per $100 or part · min $2 per package · max cover $500", ttd: "TT$13.60", usd: "US$2.00" },
      ],
    },
    {
      key: "government",
      title: "T&T Customs charges",
      subtotal: { ttd: "TT$326.54", usd: "US$48.02" },
      lines: [
        { label: "Customs duty (20%)", note: null, ttd: "TT$152.32", usd: "US$22.40" },
        { label: "Online Purchase Tax (7%)", note: null, ttd: "TT$53.31", usd: "US$7.84" },
        { label: "VAT (12.5%)", note: null, ttd: "TT$120.90", usd: "US$17.78" },
      ],
    },
  ],
  summary: "12 lb of All clothing, delivered to your door in Trinidad.",
  disclaimer: "Estimate only — a guide, not an invoice. TT$ at the Swiftbox rate of 6.80 per US$1; the rate at invoicing may differ.",
};

describe("parseMoneyUsd", () => {
  it("strips the currency prefix and thousands separators", () => {
    expect(parseMoneyUsd("US$24.50")).toBe(24.5);
    expect(parseMoneyUsd("TT$1,234.56")).toBe(1234.56);
    expect(parseMoneyUsd("US$0.00")).toBe(0);
  });
});

describe("oceanCustomsFromAirEstimate", () => {
  it("drops OPT, keeps duty unchanged, and recomputes VAT on CIF + duty only", () => {
    const c = oceanCustomsFromAirEstimate(COSMETICS_AIR);
    expect(c.dutyUsd).toBeCloseTo(70, 2);
    expect(c.vatUsd).toBeCloseTo(52.5, 2); // cif = 24.50 / 0.07 = 350; (350 + 70) × 0.125
    expect(c.extraSwiftboxLines).toEqual([{ label: "Insurance", usd: 3 }]);
    expect(c.roe).toBeCloseTo(6.8, 2);
  });

  it("an OPT-exempt category's VAT carries straight across (OPT was already 0 in air's own figure)", () => {
    const c = oceanCustomsFromAirEstimate(LAPTOPS_AIR);
    expect(c.dutyUsd).toBe(0);
    expect(c.vatUsd).toBe(0);
    expect(c.extraSwiftboxLines).toEqual([{ label: "Insurance", usd: 2 }]);
  });

  it("never carries a freight or fuel line into the extra Swiftbox lines", () => {
    const c = oceanCustomsFromAirEstimate(CLOTHING_12LB_AIR);
    expect(c.extraSwiftboxLines.some((l) => /freight|fuel/i.test(l.label))).toBe(false);
  });
});

describe("oceanLandedQuote — the required full-cost examples", () => {
  it("Cosmetics, 50 lb, US$300 = freight 69.50 + admin 5 + brokerage 3 + insurance 3.00 + duty 70.00 + VAT 52.50", () => {
    const q = oceanLandedQuote(50, 1, true, COSMETICS_AIR);
    const swiftbox = q.groups.find((g) => g.key === "swiftbox")!;
    const government = q.groups.find((g) => g.key === "government")!;
    expect(swiftbox.lines).toEqual([
      { label: "Freight", note: "50 lb × US$1.39", usd: 69.5 },
      { label: "Admin fee", note: "1 package × US$5.00 (1–2 package rate)", usd: 5 },
      { label: "Brokerage", note: "1 package × US$3.00 (1–2 package rate)", usd: 3 },
      { label: "Insurance", note: null, usd: 3 },
    ]);
    expect(government.lines).toEqual([
      { label: "Customs duty (20%)", note: null, usd: 70 },
      { label: "VAT (12.5%)", note: null, usd: 52.5 },
    ]);
    expect(q.totalUsd).toBeCloseTo(203, 2);
    expect(q.totalTtd).toBeCloseTo(1380.4, 2);
  });

  it("Laptops, 3 lb, US$200, duty-free/OPT-exempt/VAT-exempt = freight billed 10 lb 13.90 + 8 fees + insurance 2.00 + duty 0 + VAT 0", () => {
    const q = oceanLandedQuote(3, 1, true, LAPTOPS_AIR);
    const swiftbox = q.groups.find((g) => g.key === "swiftbox")!;
    const government = q.groups.find((g) => g.key === "government")!;
    expect(q.minApplied).toBe(true);
    expect(q.billedLb).toBe(10);
    expect(swiftbox.lines.find((l) => l.label === "Freight")?.usd).toBeCloseTo(13.9, 2);
    expect(swiftbox.subtotalUsd).toBeCloseTo(23.9, 2); // 13.90 + 5 + 3 + 2.00
    expect(government.lines.map((l) => l.usd)).toEqual([0, 0]);
    expect(q.totalUsd).toBeCloseTo(23.9, 2);
  });

  it("a real website answer (All clothing, 12 lb, US$100) lands at freight 16.68 + 8 fees + insurance 2.00 + duty 22.40 + VAT 16.80", () => {
    const q = oceanLandedQuote(12, 1, true, CLOTHING_12LB_AIR);
    const swiftbox = q.groups.find((g) => g.key === "swiftbox")!;
    const government = q.groups.find((g) => g.key === "government")!;
    expect(swiftbox.lines.find((l) => l.label === "Freight")?.usd).toBeCloseTo(16.68, 2);
    expect(government.lines).toEqual([
      { label: "Customs duty (20%)", note: null, usd: 22.4 },
      { label: "VAT (12.5%)", note: null, usd: 16.8 }, // cif = 7.84 / 0.07 = 112; (112 + 22.40) × 0.125
    ]);
    expect(q.totalUsd).toBeCloseTo(65.88, 2);
    expect(q.roe).toBeCloseTo(6.8, 2);
  });

  it("carries no fuel line and no Online Purchase Tax line, ever", () => {
    const q = oceanLandedQuote(50, 1, true, COSMETICS_AIR);
    const allLabels = q.groups.flatMap((g) => g.lines.map((l) => l.label));
    expect(allLabels.some((l) => /fuel|purchase tax|\bopt\b/i.test(l))).toBe(false);
  });

  it("several packages: the customs side prices once on the total weight and value, not per package", () => {
    const one = oceanLandedQuote(50, 1, true, COSMETICS_AIR);
    const asFour = oceanLandedQuote(50, 4, true, COSMETICS_AIR);
    const dutyOf = (q: typeof one) => q.groups.find((g) => g.key === "government")!.lines[0].usd;
    expect(dutyOf(asFour)).toBe(dutyOf(one));
  });
});

/* ── The admin's ocean rate card ─────────────────────────────────────────── */

describe("parseOceanRateCard", () => {
  it("reads the admin's live card shape", () => {
    const card = parseOceanRateCard({
      ratePerLb: 1.39,
      minLb: 10,
      brokerageFee: 3,
      adminFees: { tier1: 5, tier2: 3, tier3: 1 },
      tierFrom: { tier2: 3, tier3: 6 },
    });
    expect(card).toEqual(DEFAULT_OCEAN_RATE_CARD);
  });

  it("refuses a missing field, null, or the wrong shape", () => {
    expect(parseOceanRateCard(null)).toBeNull();
    expect(parseOceanRateCard({})).toBeNull();
    expect(parseOceanRateCard({ ratePerLb: 1.39, minLb: 10, brokerageFee: 3, adminFees: { tier1: 5, tier2: 3 }, tierFrom: { tier2: 3, tier3: 6 } })).toBeNull();
    expect(parseOceanRateCard({ ratePerLb: 0, minLb: 10, brokerageFee: 3, adminFees: { tier1: 5, tier2: 3, tier3: 1 }, tierFrom: { tier2: 3, tier3: 6 } })).toBeNull();
  });
});

describe("oceanShippingOnlyQuote — an owner-changed rate card flows through", () => {
  it("uses the card's rate and fees instead of the built-in defaults", () => {
    const card: OceanRateCard = {
      ratePerLb: 2,
      minLb: 10,
      brokerageFee: 4,
      adminFees: { tier1: 6, tier2: 3, tier3: 1 },
      tierFrom: { tier2: 3, tier3: 6 },
    };
    const q = oceanShippingOnlyQuote(50, 1, true, card);
    expect(q.lines[0]).toMatchObject({ label: "Freight", usd: 100 }); // 50 lb × US$2.00
    expect(q.totalUsd).toBeCloseTo(110, 2); // 100 + 6 + 4
  });

  it("falls back to the approved defaults when no card is given", () => {
    const q = oceanShippingOnlyQuote(50, 1, true);
    expect(q.totalUsd).toBeCloseTo(77.5, 2);
  });
});

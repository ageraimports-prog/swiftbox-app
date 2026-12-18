/**
 * "Check my cost" — Ocean mode's full landed estimate: Swiftbox SHIPPING
 * (freight + the two per-package fees, from the pure rule in
 * `ocean-billing-core.ts`) plus Insurance, Customs duty and VAT, read from the
 * website's AIR estimate for the same item/weight/value/destination (Brent,
 * 2026-12-16 — "I want the calculator working with everything including duty
 * vat and insurance"). Pure, client-safe on its own; the network call that
 * fetches the air estimate and the admin's ocean rate card lives in
 * `ocean-estimate.ts` (server-only). The Air path (src/lib/estimate-core.ts,
 * estimate.ts, CostCalculator.tsx) is untouched.
 *
 * TWO SHAPES, matching what "Consolidated Billing: yes/no" means to a customer:
 *  - 1 package, or Consolidated Billing ON: priced as ONE group — combined
 *    weight rounded up once, the 10 lb minimum once, fee tier by the group's
 *    package count (`oceanShipping`/`oceanGroupBilledLb`, R1/R2).
 *  - Several packages, Consolidated Billing OFF: each package ships and bills
 *    on its OWN invoice — its own minimum, and always the 1-package fee tier
 *    (R2 ties the tier to how many ocean packages are on THAT invoice).
 *
 * Given only a total weight (not each package's), it is split evenly across
 * the package count and that assumption is returned, never hidden (Brent's
 * answer to OCEAN_BILLING_PLAN.md §9 Q8). The customs side (duty, VAT,
 * insurance) is always priced once, on the TOTAL weight and TOTAL declared
 * value — never per package — matching the website's own ocean quote
 * (web-agentQuote.ts `oceanQuote()`: the customs answer doesn't change with
 * Consolidated Billing, only the Swiftbox shipping lines do).
 */

import {
  DEFAULT_OCEAN_SETTINGS,
  evenSplit,
  groupBasis,
  minimumBasisOne,
  oceanBilledLb,
  oceanFeeLines,
  oceanFeeTier,
  oceanGroupBilledLb,
  type OceanSettings,
} from "./ocean-billing-core";
import { OCEAN_RATE_PER_LB } from "./ocean-rate";
import type { Estimate } from "./estimate-core";

export type OceanQuoteLine = { label: string; basis: string; usd: number };

export type OceanQuote = {
  packages: number;
  /** Priced as one group (1 package always is; several only with Consolidated Billing on). */
  consolidated: boolean;
  /** True when more than one package shares a single customer-entered total weight. */
  assumedEvenSplit: boolean;
  billedLb: number;
  minApplied: boolean;
  lines: OceanQuoteLine[];
  totalUsd: number;
};

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** US$ line for a lb figure, e.g. "10 lb × US$1.39". */
const perLbBasis = (lb: number, rate: number) => `${lb} lb × US$${rate.toFixed(2)}`;

export function oceanCalculatorQuote(
  totalWeightLb: number,
  packagesInput: number,
  consolidated: boolean,
  settings: OceanSettings = DEFAULT_OCEAN_SETTINGS,
  ratePerLb: number = OCEAN_RATE_PER_LB
): OceanQuote {
  const packages = Math.max(1, Math.floor(packagesInput) || 1);
  const weights = evenSplit(totalWeightLb, packages);
  const assumedEvenSplit = packages > 1;
  const asGroup = packages === 1 || consolidated;

  if (asGroup) {
    const g = oceanGroupBilledLb(weights, settings.minLb);
    const freightUsd = r2(g.billedLb * ratePerLb);
    const basis =
      packages === 1
        ? g.minApplied
          ? minimumBasisOne(g.combinedLb, settings.minLb, ratePerLb)
          : perLbBasis(g.billedLb, ratePerLb)
        : groupBasis(packages, g.combinedLb, g.roundedLb, g.billedLb, ratePerLb, g.minApplied, settings.minLb);
    const feeLines = oceanFeeLines(packages, settings, 1);
    const lines: OceanQuoteLine[] = [
      { label: "Freight", basis, usd: freightUsd },
      ...feeLines.map((l) => ({ label: l.description, basis: l.basis, usd: l.amount })),
    ];
    return {
      packages,
      consolidated: asGroup,
      assumedEvenSplit,
      billedLb: g.billedLb,
      minApplied: g.minApplied,
      lines,
      totalUsd: r2(lines.reduce((a, l) => a + l.usd, 0)),
    };
  }

  // Consolidated Billing OFF, several packages: each bills on its own — its
  // own minimum, and always the 1-package fee tier (R2).
  let billedLb = 0;
  let minApplied = false;
  let freightUsd = 0;
  for (const w of weights) {
    const b = oceanBilledLb(Math.ceil(w - 1e-9), settings.minLb);
    billedLb += b.billedLb;
    if (b.minApplied) minApplied = true;
    freightUsd = r2(freightUsd + b.billedLb * ratePerLb);
  }
  const t = oceanFeeTier(1, settings);
  const adminUsd = r2(t.adminPerPkg * packages);
  const brokerageUsd = r2(t.brokeragePerPkg * packages);
  const lines: OceanQuoteLine[] = [
    { label: "Freight", basis: `${packages} packages billed separately, ${billedLb} lb × US$${ratePerLb.toFixed(2)}${minApplied ? ` (${settings.minLb} lb minimum each)` : ""}`, usd: freightUsd },
    ...(adminUsd > 0 ? [{ label: "Admin fee", basis: `${packages} × US$${t.adminPerPkg.toFixed(2)} (1 package rate, billed separately)`, usd: adminUsd }] : []),
    ...(brokerageUsd > 0 ? [{ label: "Brokerage", basis: `${packages} × US$${t.brokeragePerPkg.toFixed(2)}`, usd: brokerageUsd }] : []),
  ];
  return {
    packages,
    consolidated: false,
    assumedEvenSplit,
    billedLb,
    minApplied,
    lines,
    totalUsd: r2(lines.reduce((a, l) => a + l.usd, 0)),
  };
}

/** "Under 10 lb? …" — shown once the minimum changed the figure. */
export const OCEAN_MINIMUM_NOTE = "Ocean has a 10 lb minimum per package (with Consolidated Billing, on the combined weight) — lighter packages are billed as 10 lb.";

/* ── The admin's ocean rate card ──────────────────────────────────────────
   GET admin.swiftboxtt.com/api/public/ocean-rates (fetched server-side by
   ocean-estimate.ts). Owner changes in the admin flow through once this
   parses; a card that can't be read or doesn't parse falls back to the
   approved defaults so the customer still gets an estimate. */

export type OceanRateCard = {
  ratePerLb: number;
  minLb: number;
  brokerageFee: number;
  adminFees: { tier1: number; tier2: number; tier3: number };
  tierFrom: { tier2: number; tier3: number };
};

/** Brent's approved defaults (OCEAN_BILLING_PLAN.md) — used only when the admin's card can't be read. */
export const DEFAULT_OCEAN_RATE_CARD: OceanRateCard = {
  ratePerLb: OCEAN_RATE_PER_LB,
  minLb: DEFAULT_OCEAN_SETTINGS.minLb,
  brokerageFee: DEFAULT_OCEAN_SETTINGS.brokerageFee,
  adminFees: {
    tier1: DEFAULT_OCEAN_SETTINGS.adminFeeTier1,
    tier2: DEFAULT_OCEAN_SETTINGS.adminFeeTier2,
    tier3: DEFAULT_OCEAN_SETTINGS.adminFeeTier3,
  },
  tierFrom: { tier2: DEFAULT_OCEAN_SETTINGS.tier2From, tier3: DEFAULT_OCEAN_SETTINGS.tier3From },
};

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);

/** The admin's card, validated field by field (mirrors the website's `parseOceanCard`), or null. */
export function parseOceanRateCard(body: unknown): OceanRateCard | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  const a = (b.adminFees ?? {}) as Record<string, unknown>;
  const t = (b.tierFrom ?? {}) as Record<string, unknown>;
  const ratePerLb = num(b.ratePerLb);
  const minLb = num(b.minLb);
  const brokerageFee = num(b.brokerageFee);
  const tier1 = num(a.tier1);
  const tier2 = num(a.tier2);
  const tier3 = num(a.tier3);
  const tier2From = num(t.tier2);
  const tier3From = num(t.tier3);
  if (!ratePerLb || minLb === null || brokerageFee === null) return null;
  if (tier1 === null || tier2 === null || tier3 === null) return null;
  if (!tier2From || !tier3From) return null;
  return {
    ratePerLb,
    minLb,
    brokerageFee,
    adminFees: { tier1, tier2, tier3 },
    tierFrom: { tier2: tier2From, tier3: tier3From },
  };
}

function settingsFromCard(card: OceanRateCard): OceanSettings {
  return {
    minLb: card.minLb,
    brokerageFee: card.brokerageFee,
    adminFeeTier1: card.adminFees.tier1,
    adminFeeTier2: card.adminFees.tier2,
    adminFeeTier3: card.adminFees.tier3,
    tier2From: card.tierFrom.tier2,
    tier3From: card.tierFrom.tier3,
    rulesForAirShipped: false,
  };
}

/** The shipping-only quote (freight + Admin fee + Brokerage), priced off a rate card instead of the plain constant. */
export function oceanShippingOnlyQuote(
  totalWeightLb: number,
  packagesInput: number,
  consolidated: boolean,
  rateCard: OceanRateCard = DEFAULT_OCEAN_RATE_CARD
): OceanQuote {
  return oceanCalculatorQuote(totalWeightLb, packagesInput, consolidated, settingsFromCard(rateCard), rateCard.ratePerLb);
}

/* ── Duty, VAT and insurance, from the website's AIR estimate ────────────── */

/** "US$1,234.56" / "TT$1,234.56" → 1234.56. Defensive against a stray format; never throws. */
export function parseMoneyUsd(s: string): number {
  const n = Number(s.replace(/[^0-9.-]/g, ""));
  return Number.isFinite(n) ? n : 0;
}

export type OceanCustomsLine = { label: string; usd: number };

export type OceanCustoms = {
  /** Swiftbox lines besides freight/fuel — Insurance, TV handling, etc. — passed through unchanged. */
  extraSwiftboxLines: OceanCustomsLine[];
  dutyLabel: string;
  dutyUsd: number;
  vatLabel: string;
  vatUsd: number;
  /** TT$ per US$1, derived from the air answer's own freight line; falls back to 6.80. */
  roe: number;
  tobago: { label: string; ttd: number } | null;
};

const OPT_RATE = 0.07;
const VAT_RATE = 0.125;
const DEFAULT_ROE = 6.8;
const AIR_SHIPPING_LINE = /^Air freight\b|^Fuel surcharge\b/i;

/**
 * Ocean carries no OPT and no fuel. Duty is unchanged — it depends only on
 * CIF and the category's own rate, never the freight mode. VAT drops OPT from
 * its base: when the air answer charged OPT, `cif = opt ÷ 7%` (OPT is CIF ×
 * 7%) and ocean VAT = (cif + duty) × 12.5%; an OPT-exempt category already
 * has OPT = 0 in air's own figure, so its VAT carries straight across
 * unchanged; a VAT-exempt category stays at zero either way. Mirrors the
 * website's oceanQuote() (mode "sea": OPT off, VAT recomputed on CIF + duty
 * only) without needing the category table here.
 */
export function oceanCustomsFromAirEstimate(air: Estimate): OceanCustoms {
  const [swiftboxGroup, governmentGroup] = air.groups;
  const extraSwiftboxLines = swiftboxGroup.lines
    .filter((l) => !AIR_SHIPPING_LINE.test(l.label))
    .map((l) => ({ label: l.label, usd: parseMoneyUsd(l.usd) }));

  const [dutyLine, optLine, vatLine] = governmentGroup.lines;
  const dutyUsd = parseMoneyUsd(dutyLine.usd);
  const optUsd = parseMoneyUsd(optLine.usd);
  const vatUsdAir = parseMoneyUsd(vatLine.usd);
  const vatUsd = vatUsdAir === 0 ? 0 : optUsd === 0 ? vatUsdAir : r2((optUsd / OPT_RATE + dutyUsd) * VAT_RATE);

  const freightLine = swiftboxGroup.lines[0];
  const freightUsd = freightLine ? parseMoneyUsd(freightLine.usd) : 0;
  const freightTtd = freightLine ? parseMoneyUsd(freightLine.ttd) : 0;
  const derivedRoe = freightUsd > 0 ? Math.round((freightTtd / freightUsd) * 100) / 100 : 0;

  return {
    extraSwiftboxLines,
    dutyLabel: dutyLine.label,
    dutyUsd,
    vatLabel: vatLine.label,
    vatUsd,
    roe: derivedRoe > 0 ? derivedRoe : DEFAULT_ROE,
    tobago: air.tobago ? { label: air.tobago.label, ttd: parseMoneyUsd(air.tobago.ttd) } : null,
  };
}

/* ── The full landed quote ─────────────────────────────────────────────── */

export type OceanLandedLine = { label: string; note: string | null; usd: number };
export type OceanLandedGroup = { key: "swiftbox" | "government"; title: string; subtotalUsd: number; lines: OceanLandedLine[] };

export type OceanLandedQuote = {
  packages: number;
  consolidated: boolean;
  assumedEvenSplit: boolean;
  billedLb: number;
  minApplied: boolean;
  roe: number;
  totalUsd: number;
  totalTtd: number;
  tobago: { label: string; ttd: number } | null;
  groups: OceanLandedGroup[];
};

/**
 * The full Ocean cost to the door: the shipping-only quote above (freight +
 * Admin fee + Brokerage) plus Insurance, Customs duty and VAT from `air` —
 * the website's AIR estimate for the same item, the TOTAL weight and TOTAL
 * declared value, and destination. No fuel line, no OPT line, ever.
 */
export function oceanLandedQuote(
  totalWeightLb: number,
  packagesInput: number,
  consolidated: boolean,
  air: Estimate,
  rateCard: OceanRateCard = DEFAULT_OCEAN_RATE_CARD
): OceanLandedQuote {
  const shipping = oceanShippingOnlyQuote(totalWeightLb, packagesInput, consolidated, rateCard);
  const customs = oceanCustomsFromAirEstimate(air);

  const swiftboxLines: OceanLandedLine[] = [
    ...shipping.lines.map((l) => ({ label: l.label, note: l.basis, usd: l.usd })),
    ...customs.extraSwiftboxLines.map((l) => ({ label: l.label, note: null, usd: l.usd })),
  ];
  const swiftboxSubtotalUsd = r2(swiftboxLines.reduce((a, l) => a + l.usd, 0));

  const governmentLines: OceanLandedLine[] = [
    { label: customs.dutyLabel, note: null, usd: customs.dutyUsd },
    { label: customs.vatLabel, note: null, usd: customs.vatUsd },
  ];
  const governmentSubtotalUsd = r2(governmentLines.reduce((a, l) => a + l.usd, 0));

  const totalUsd = r2(swiftboxSubtotalUsd + governmentSubtotalUsd);
  const totalTtd = r2(totalUsd * customs.roe + (customs.tobago?.ttd ?? 0));

  return {
    packages: shipping.packages,
    consolidated: shipping.consolidated,
    assumedEvenSplit: shipping.assumedEvenSplit,
    billedLb: shipping.billedLb,
    minApplied: shipping.minApplied,
    roe: customs.roe,
    totalUsd,
    totalTtd,
    tobago: customs.tobago,
    groups: [
      { key: "swiftbox", title: "Swiftbox charges", subtotalUsd: swiftboxSubtotalUsd, lines: swiftboxLines },
      { key: "government", title: "T&T Customs charges", subtotalUsd: governmentSubtotalUsd, lines: governmentLines },
    ],
  };
}

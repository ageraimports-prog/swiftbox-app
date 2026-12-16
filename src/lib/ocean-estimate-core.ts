/**
 * "Check my cost" — Ocean mode's Swiftbox SHIPPING estimate (freight + the two
 * per-package fees), from the pure rule in `ocean-billing-core.ts`. Pure,
 * client-safe: no DB, no network.
 *
 * Duty, VAT and insurance are deliberately NOT estimated here: they come from
 * swiftboxtt.com's calculator (src/lib/estimate.ts), which does not yet quote
 * Ocean (OCEAN_BILLING_PLAN.md §7 — the website's Ocean quote endpoint is still
 * unmerged). Rather than guess a duty/VAT figure locally, Ocean mode shows the
 * Swiftbox shipping cost only, clearly labelled, and says so. The Air path
 * (src/lib/estimate-core.ts, estimate.ts, CostCalculator.tsx) is untouched.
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
 * answer to OCEAN_BILLING_PLAN.md §9 Q8).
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
export const OCEAN_MINIMUM_NOTE = "Ocean has a 10 lb minimum per shipment — lighter packages are billed as 10 lb.";

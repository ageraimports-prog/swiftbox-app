/**
 * COPY of SwiftboxAdmin `lib/ocean-billing-core.ts` (branch
 * claude/festive-davinci-thrlqa, OCEAN_BILLING_PLAN.md, Brent 2026-12-16) — PURE,
 * unmodified except for this header. The admin owns the rule; this app never
 * writes an invoice, so it never needs the server half (`oceanFeesReady`,
 * settings reads) — only this pure arithmetic, for "Check my cost" (Ocean mode)
 * and for reading/labelling an invoice's own 'fee' lines.
 *
 * Keep in step with the admin's copy. If the admin's copy changes, copy it here
 * again verbatim.
 *
 * THE RULES
 *  R1 Minimum chargeable weight (`ocean_min_lb`, default 10).
 *     - An ordinary ocean invoice bills EACH package at max(chargeable lb, min).
 *     - A combined invoice priced as one group (a Consolidated Bill's combined
 *       invoice, or Break consolidation → "Bill together"): Σ exact weights,
 *       rounded up ONCE, then the minimum ONCE.
 *  R2 Two fee lines, "Admin fee" and "Brokerage", per package, tiered by the
 *     number of ocean packages on THIS invoice (1–2 / 3–5 / 6+ by default).
 *  R3 Ocean carries no fuel and no OPT (unchanged, not decided here).
 *  R4 Future generations and drafts only; issued invoices never change.
 *
 * WHO GETS THEM. Only a package that really travelled by sea (its ship_no says
 * SEA or OCEAN — the one derivation, shippedModeFromShipNo). A package that
 * FLEW but is billed ocean gets the ocean per-lb rate only — no minimum, no
 * fees — unless the owner switches `ocean_rules_for_air_shipped` on (Brent's
 * answer 1(b), 2026-12-16).
 *
 * All amounts USD; converted at the invoice's own frozen ROE like freight.
 */

export type OceanSettings = {
  /** Minimum chargeable pounds (R1). 0 = no minimum. */
  minLb: number;
  /** Brokerage per package, every tier. */
  brokerageFee: number;
  /** Admin fee per package for tier 1 / 2 / 3. */
  adminFeeTier1: number;
  adminFeeTier2: number;
  adminFeeTier3: number;
  /** Tier 2 starts at this many packages (default 3); tier 3 at this many (default 6). */
  tier2From: number;
  tier3From: number;
  /** Apply the minimum + fees to an AIR-shipped package billed ocean too (default off). */
  rulesForAirShipped: boolean;
};

export const DEFAULT_OCEAN_SETTINGS: OceanSettings = {
  minLb: 10,
  brokerageFee: 3,
  adminFeeTier1: 5,
  adminFeeTier2: 3,
  adminFeeTier3: 1,
  tier2From: 3,
  tier3From: 6,
  rulesForAirShipped: false,
};

/** The invoice line type the two fees are written as (migration 127). */
export const OCEAN_FEE_LINE_TYPE = "fee";
export const ADMIN_FEE_LABEL = "Admin fee";
export const BROKERAGE_LABEL = "Brokerage";
/** After the shipping lines and billing adjustments (1–8), before owner lines (20+). */
export const ADMIN_FEE_SORT_ORDER = 9;
export const BROKERAGE_SORT_ORDER = 10;
/** ORDER BY for an invoice's lines: the fee lines sit with Insurance (sort 3), the rest as stored. */
export const OCEAN_LINE_ORDER_SQL = "CASE WHEN line_type = 'fee' THEN 3 ELSE sort_order END, sort_order";
/** Said when a real ocean invoice is refused before migration 127 has run. */
export const OCEAN_FEES_MIGRATION_MESSAGE =
  "Ocean billing needs migration 127 (the Admin fee and Brokerage lines) — run it in phpMyAdmin first. Nothing was changed.";

const r2 = (n: number) => {
  const v = Number.isFinite(n) ? n : 0;
  return Math.sign(v) * Math.round((Math.abs(v) + Number.EPSILON) * 100) / 100;
};
const cents = (n: number) => Math.round(r2(n) * 100);
const money = (n: number) => r2(n).toFixed(2);
/** "10", "7.5" — never "10.00". */
const lb = (n: number) => String(Math.round(n * 10000) / 10000);

/** Settings → the rules' shape (keys as in lib/settings-def.ts). Missing keys fall back to the defaults. */
export function oceanSettingsFrom(s: Partial<Record<string, number>>): OceanSettings {
  const n = (k: string, d: number) => {
    const v = Number(s[k]);
    return Number.isFinite(v) ? v : d;
  };
  const d = DEFAULT_OCEAN_SETTINGS;
  return {
    minLb: Math.max(0, n("ocean_min_lb", d.minLb)),
    brokerageFee: Math.max(0, n("ocean_brokerage_fee", d.brokerageFee)),
    adminFeeTier1: Math.max(0, n("ocean_admin_fee_tier1", d.adminFeeTier1)),
    adminFeeTier2: Math.max(0, n("ocean_admin_fee_tier2", d.adminFeeTier2)),
    adminFeeTier3: Math.max(0, n("ocean_admin_fee_tier3", d.adminFeeTier3)),
    tier2From: Math.max(2, Math.round(n("ocean_fee_tier2_from", d.tier2From))),
    tier3From: Math.max(3, Math.round(n("ocean_fee_tier3_from", d.tier3From))),
    rulesForAirShipped: n("ocean_rules_for_air_shipped", 0) === 1,
  };
}

/** Did the goods really travel by sea? The ship_no is the record (`-SEA-` / `-OCEAN-`). */
export function travelledBySea(shipNo: string | null | undefined): boolean {
  const m = /-(AIR|SEA|OCEAN)-/i.exec(shipNo ?? "");
  return !!m && m[1].toUpperCase() !== "AIR";
}

/**
 * Do the ocean minimum + fees apply to this package? Billed ocean AND (it
 * travelled by sea, OR the owner turned the rules on for air-shipped packages).
 * A ship_no that does not say how it travelled is not "sea".
 */
export function oceanRulesApply(billingMode: string, shipNo: string | null | undefined, s: Pick<OceanSettings, "rulesForAirShipped">): boolean {
  if (billingMode !== "ocean") return false;
  return travelledBySea(shipNo) || s.rulesForAirShipped;
}

/** R1, one package: the pounds freight is charged on. */
export function oceanBilledLb(chargeableLb: number, minLb: number): { billedLb: number; minApplied: boolean } {
  const w = Math.max(0, Number(chargeableLb) || 0);
  const m = Math.max(0, Number(minLb) || 0);
  return w < m ? { billedLb: m, minApplied: true } : { billedLb: w, minApplied: false };
}

/**
 * R1, a group (combined invoice): Σ exact weights to 4 dp, rounded up ONCE to the
 * whole pound, then the minimum ONCE. 7.5 lb → 8 lb → 10 lb.
 */
export function oceanGroupBilledLb(exactLbs: number[], minLb: number): { combinedLb: number; roundedLb: number; billedLb: number; minApplied: boolean } {
  const combinedLb = Math.round(exactLbs.reduce((a, w) => a + Math.max(0, Number(w) || 0), 0) * 10000) / 10000;
  const roundedLb = Math.ceil(combinedLb - 1e-9);
  const { billedLb, minApplied } = oceanBilledLb(roundedLb, minLb);
  return { combinedLb, roundedLb, billedLb, minApplied };
}

/** R2: which tier `count` packages fall in, and its per-package fees. */
export function oceanFeeTier(count: number, s: OceanSettings): { tier: 1 | 2 | 3; adminPerPkg: number; brokeragePerPkg: number; label: string } {
  const c = Math.max(0, Math.floor(count));
  const t2 = Math.max(2, s.tier2From);
  const t3 = Math.max(t2 + 1, s.tier3From);
  if (c >= t3) return { tier: 3, adminPerPkg: r2(s.adminFeeTier3), brokeragePerPkg: r2(s.brokerageFee), label: `${t3}+ package rate` };
  if (c >= t2) return { tier: 2, adminPerPkg: r2(s.adminFeeTier2), brokeragePerPkg: r2(s.brokerageFee), label: `${t2}–${t3 - 1} package rate` };
  return { tier: 1, adminPerPkg: r2(s.adminFeeTier1), brokeragePerPkg: r2(s.brokerageFee), label: t2 - 1 === 1 ? "1 package rate" : `1–${t2 - 1} package rate` };
}

export type OceanFeeLine = {
  lineType: typeof OCEAN_FEE_LINE_TYPE;
  description: typeof ADMIN_FEE_LABEL | typeof BROKERAGE_LABEL;
  currency: "USD";
  amount: number;
  amountTtd: number;
  sortOrder: number;
  qty: number;
  unit: string;
  rate: number;
  basis: string;
};

/**
 * R2: the two fee lines for `count` ocean packages on one invoice, at `roe`.
 * A zero-fee line is never written (a setting of 0 removes that line).
 */
export function oceanFeeLines(count: number, s: OceanSettings, roe: number): OceanFeeLine[] {
  const c = Math.max(0, Math.floor(count));
  if (c === 0) return [];
  const t = oceanFeeTier(c, s);
  const pk = c === 1 ? "1 package" : `${c} packages`;
  const make = (description: OceanFeeLine["description"], per: number, sortOrder: number): OceanFeeLine => {
    const amount = r2(c * per);
    return {
      lineType: OCEAN_FEE_LINE_TYPE, description, currency: "USD", amount, amountTtd: r2(amount * roe), sortOrder,
      qty: c, unit: "package", rate: per, basis: `${pk} × US$${money(per)} (${t.label})`,
    };
  };
  return [
    make(ADMIN_FEE_LABEL, t.adminPerPkg, ADMIN_FEE_SORT_ORDER),
    make(BROKERAGE_LABEL, t.brokeragePerPkg, BROKERAGE_SORT_ORDER),
  ].filter((l) => l.amount > 0);
}

/** Σ of both fees, USD, for `count` packages. */
export function oceanFeesUsd(count: number, s: OceanSettings): number {
  const c = Math.max(0, Math.floor(count));
  if (c === 0) return 0;
  const t = oceanFeeTier(c, s);
  return r2(c * t.adminPerPkg + c * t.brokeragePerPkg);
}

/** Is this stored line one of the two ocean fee lines? */
export function isOceanFeeLine(l: { lineType: string }): boolean {
  return l.lineType === OCEAN_FEE_LINE_TYPE;
}

/** "admin_fee" / "brokerage" — the editor's key for removing one fee line on its own. */
export function feeKeyOf(l: { lineType: string; description: string }): "admin_fee" | "brokerage" | null {
  if (!isOceanFeeLine(l)) return null;
  return /broker/i.test(l.description) ? "brokerage" : "admin_fee";
}

/** The freight line's wording when the minimum changed the figure (one package). */
export function minimumBasisOne(actualLb: number, minLb: number, rate: number): string {
  return `Minimum charge: ${lb(minLb)} lb (actual ${lb(actualLb)} lb) × US$${money(rate)}`;
}

/** Several packages on an ordinary invoice, some raised to the minimum. */
export function minimumBasisMany(packages: { wr: string; actualLb: number; billedLb: number }[], rate: number, minLb: number): string {
  const billed = packages.reduce((a, p) => a + p.billedLb, 0);
  const raised = packages.filter((p) => p.billedLb > p.actualLb + 1e-9).map((p) => p.wr);
  const head = `${packages.length} packages, ${lb(billed)} lb billed × US$${money(rate)}`;
  return raised.length ? `${head} — minimum charge ${lb(minLb)} lb on ${raised.join(", ")}` : head;
}

/** The group freight wording (combined invoice). Short: the basis column holds 80 characters. */
export function groupBasis(count: number, combinedLb: number, roundedLb: number, billedLb: number, rate: number, minApplied: boolean, minLb: number): string {
  const head = `${count} package${count === 1 ? "" : "s"}, ${lb(combinedLb)} lb combined`;
  return minApplied
    ? `${head} — Minimum charge: ${lb(minLb)} lb × US$${money(rate)}`
    : `${head}, rounded up once to ${lb(roundedLb)} lb × US$${money(rate)}`;
}

/**
 * The whole ocean shipping charge (freight + fees, before insurance) for a set of
 * packages — what the tests lock and what the website quote reads.
 *  - consolidated: Σ exact weights, rounded up once, minimum once.
 *  - not consolidated: each package rounded up to the whole pound, minimum each.
 */
export function oceanShipping(input: {
  weights: number[];
  consolidated: boolean;
  ratePerLb: number;
  settings: OceanSettings;
}): { chargeableLb: number; billedLb: number; minApplied: boolean; freightUsd: number; adminUsd: number; brokerageUsd: number; feesUsd: number; totalUsd: number; packages: number } {
  const ws = input.weights.map((w) => Math.max(0, Number(w) || 0));
  const count = ws.length;
  let chargeableLb: number, billedLb: number, minApplied: boolean;
  if (input.consolidated) {
    const g = oceanGroupBilledLb(ws, input.settings.minLb);
    chargeableLb = g.roundedLb;
    billedLb = g.billedLb;
    minApplied = g.minApplied;
  } else {
    const per = ws.map((w) => oceanBilledLb(Math.ceil(w - 1e-9), input.settings.minLb));
    chargeableLb = ws.reduce((a, w) => a + Math.ceil(w - 1e-9), 0);
    billedLb = per.reduce((a, p) => a + p.billedLb, 0);
    minApplied = per.some((p) => p.minApplied);
  }
  const freightUsd = r2(billedLb * input.ratePerLb);
  const t = oceanFeeTier(count, input.settings);
  const adminUsd = count ? r2(count * t.adminPerPkg) : 0;
  const brokerageUsd = count ? r2(count * t.brokeragePerPkg) : 0;
  const feesUsd = r2(adminUsd + brokerageUsd);
  return { chargeableLb, billedLb, minApplied, freightUsd, adminUsd, brokerageUsd, feesUsd, totalUsd: (cents(freightUsd) + cents(feesUsd)) / 100, packages: count };
}

/** A total weight split evenly across `count` packages (the quote's stated assumption, Brent's answer 8). */
export function evenSplit(totalLb: number, count: number): number[] {
  const c = Math.max(1, Math.floor(count));
  const each = Math.max(0, Number(totalLb) || 0) / c;
  return Array.from({ length: c }, () => Math.round(each * 10000) / 10000);
}

/**
 * Ocean's per-pound rate (Brent, OCEAN_BILLING_PLAN.md, 2026-12-16): US$1.39/lb,
 * no fuel. Not part of `ocean-billing-core.ts` on purpose — that copied pure
 * module takes `ratePerLb` as an argument (the admin reads the figure from
 * `ocean_freight_rate` in its own settings table). This app has no settings
 * table to read, so the rate is a plain constant here, used only by the Ocean
 * calculator and address copy — never by the Air path, which is unchanged.
 */
export const OCEAN_RATE_PER_LB = 1.39;

/** Shown wherever the Ocean rate is quoted to a customer. */
export const OCEAN_RATE_LINE = "US$1.39/lb door-to-door";

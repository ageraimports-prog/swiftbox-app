/**
 * Swiftbox Ocean — timing and minimum, as customers see them (Brent, 2026-12-17).
 * The same facts as the website (src/lib/oceanCopy.ts there) and the WhatsApp bot:
 * open now; first shipment leaves Miami 15 January 2027 (tentatively — the ONLY
 * tentative fact), first deliveries in February, then weekly; about 3–4 weeks from
 * arrival at the ocean warehouse in Miami to delivery in T&T; 10 lb minimum per
 * package, or once on the combined weight with Consolidated Billing. Copy only:
 * the arithmetic is ocean-billing-core.ts / ocean-estimate-core.ts.
 */
/**
 * Ocean fees (Brent, 2026-12-17: the admin fee tiers are a selling point). As the admin
 * bills them: US$3 brokerage per package; admin US$5 per package, US$3 each for 3–5
 * packages on one bill, US$1 each for 6+ (ocean-billing-core.ts). Same words as the website.
 */
export const OCEAN_FEES_SHORT = "+ US$3 brokerage + US$5 admin per package — less when you ship 3 or more together";
export const OCEAN_ADMIN_TIERS =
  "Admin fee: US$5 per package; 3–5 packages on one bill: US$3 each; 6+: US$1 each. Add packages together with free Consolidated Billing.";

export const OCEAN_OPEN_NOW = "Open now — start sending to your Ocean address today.";

export const OCEAN_SCHEDULE =
  "First shipment leaves Miami 15 Jan (tentatively), so the first deliveries are in February. Then weekly — about 3–4 weeks from arrival in Miami to delivery.";

export const OCEAN_MINIMUM_RULE =
  "10 lb minimum per package. With Consolidated Billing, the minimum is on the combined weight of your ocean packages, so small packages add up together.";

/** The calculator's billed-weight note: per package, or on the combined weight with Consolidated Billing. */
export function oceanMinimumBilledNote(billedLb: number): string {
  return `Ocean has a 10 lb minimum per package (with Consolidated Billing, on the combined weight), so this is billed as ${billedLb} lb.`;
}

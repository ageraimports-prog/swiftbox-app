/**
 * "New: Swiftbox Ocean" dashboard banner — the pure predicate + locked copy
 * (Brent, 2026-12-16: the rate, and that Ocean carries no 7% online purchase
 * tax), the same pattern as `IosAppStrip`'s `wantsIosAppStrip`: a plain test
 * locks the wording and the dismiss key without needing a DOM.
 *
 * No admin/owner broadcast or notice table exists for the app to read (checked
 * before building this), so dismissal is a versioned localStorage key — bump
 * the version to show it again after a real change, never to re-show it to
 * someone who already dismissed the same announcement.
 */
// v2 (2026-12-17): open now + first shipment / weekly timing — a real change, shown again once.
export const OCEAN_BANNER_DISMISS_KEY = "swiftbox.oceanBanner.v2";

export const OCEAN_BANNER_TITLE = "Swiftbox Ocean";
export const OCEAN_BANNER_BODY =
  "Big or heavy items ship by sea at a much lower rate than air: US$1.39/lb + US$3 brokerage + US$5 admin per package — less when you ship 3 or more together — with no 7% online purchase tax. Open now — first shipment leaves Miami 15 Jan (tentatively), first deliveries in February, then weekly.";

/** Shown unless the customer already dismissed THIS version of the banner. */
export function wantsOceanBanner(dismissed: string | null): boolean {
  return dismissed !== "1";
}

/**
 * "New: Swiftbox Ocean" dashboard banner — the pure predicate + locked copy
 * (Brent, 2026-12-16: the rate, free delivery, and that Ocean carries no 7%
 * online purchase tax), the same pattern as `IosAppStrip`'s
 * `wantsIosAppStrip`: a plain test locks the wording and the dismiss key
 * without needing a DOM.
 *
 * No admin/owner broadcast or notice table exists for the app to read (checked
 * before building this), so dismissal is a versioned localStorage key — bump
 * the version to show it again after a real change, never to re-show it to
 * someone who already dismissed the same announcement.
 */
export const OCEAN_BANNER_DISMISS_KEY = "swiftbox.oceanBanner.v1";

export const OCEAN_BANNER_TITLE = "Swiftbox Ocean";
export const OCEAN_BANNER_BODY =
  "Big items? Ship by sea from US$1.39/lb door-to-door, with free delivery in Trinidad and no 7% online purchase tax on Ocean.";

/** Shown unless the customer already dismissed THIS version of the banner. */
export function wantsOceanBanner(dismissed: string | null): boolean {
  return dismissed !== "1";
}

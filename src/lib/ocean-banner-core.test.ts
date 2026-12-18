import { describe, expect, it } from "vitest";
import { OCEAN_BANNER_BODY, OCEAN_BANNER_DISMISS_KEY, wantsOceanBanner } from "./ocean-banner-core";

describe("Ocean launch banner", () => {
  it("shows until dismissed", () => {
    expect(wantsOceanBanner(null)).toBe(true);
    expect(wantsOceanBanner("1")).toBe(false);
  });

  it("the dismiss key is versioned, so a later change can show it again", () => {
    expect(OCEAN_BANNER_DISMISS_KEY).toBe("swiftbox.oceanBanner.v2");
  });

  it("states the rate and no 7% online purchase tax — never free delivery, a package count or a competitor", () => {
    expect(OCEAN_BANNER_BODY).toBe(
      "Big or heavy items ship by sea at a much lower rate than air: US$1.39/lb + US$3 brokerage + US$5 admin per package — less when you ship 3 or more together — with no 7% online purchase tax. Open now — first shipment leaves Miami 15 Jan (tentatively), first deliveries in February, then weekly."
    );
    expect(OCEAN_BANNER_BODY).not.toMatch(/coming soon/i);
    expect(OCEAN_BANNER_BODY).toMatch(/US\$1\.39\/lb/);
    expect(OCEAN_BANNER_BODY).toMatch(/no 7% online purchase tax/i);
    expect(OCEAN_BANNER_BODY).toMatch(/US\$5 admin per package — less when you ship 3 or more together/);
    expect(OCEAN_BANNER_BODY).not.toMatch(/free delivery/i);
    expect(OCEAN_BANNER_BODY).not.toMatch(/\d+\s*packages?/i);
  });
});

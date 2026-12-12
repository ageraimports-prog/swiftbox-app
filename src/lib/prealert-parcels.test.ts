import { describe, expect, it } from "vitest";
import { matchPrealertParcels, parcelStatusLabel, PARCEL_WAITING_HINT } from "./prealert-parcels-core";
import { PREALERT_NOT_RECEIVED_LABEL, prealertFacingStatus } from "./customer-facing-status-core";

// PA-894, Reena Bachan #1507 (2026-12-12): four Amazon numbers in one field, all four received.
const PA894 = "TBA336974854179,TBA336945736316,TBA336984136012, TBA336959249419";
const PKGS = [
  { pkId: 3203, wr: "WR2272", code: "SWF001046", description: "Cosmetics", tracking: "TBA336974854179" },
  { pkId: 3293, wr: "WR2362", code: "SWF001136", description: "Cosmetics", tracking: "TBA336945736316" },
  { pkId: 3422, wr: "WR2491", code: "SWF001245", description: "Computer accessory", tracking: "TBA336984136012" },
  { pkId: 3378, wr: "WR2447", code: "SWF001222", description: "Kit", tracking: "TBA336959249419" },
  { pkId: 3366, wr: "WR2435", code: "SWF001216", description: "Mouse pad", tracking: "TBA336972575334" },
];

describe("a pre-alert number by number", () => {
  it("PA-894 is 4 of 4 received, each to its own package", () => {
    const p = matchPrealertParcels(PA894, PKGS);
    expect(p.state).toBe("received");
    expect([p.matched, p.total]).toEqual([4, 4]);
    expect(p.numbers.map((n) => n.match?.ref)).toEqual(["SWF001046", "SWF001136", "SWF001245", "SWF001222"]);
    expect(parcelStatusLabel(p)).toBe("Received 4 of 4");
  });
  it("2 of 4 reads Received 2 of 4, the rest Waiting to match", () => {
    const p = matchPrealertParcels(PA894, PKGS.slice(0, 2));
    expect(p.state).toBe("partial");
    expect(parcelStatusLabel(p)).toBe("Received 2 of 4");
    expect(p.numbers.filter((n) => !n.match).map((n) => n.number)).toEqual(["TBA336984136012", "TBA336959249419"]);
  });
  it("nothing yet reads Waiting to match", () => {
    expect(parcelStatusLabel(matchPrealertParcels(PA894, []))).toBe("Waiting to match");
    expect(parcelStatusLabel(matchPrealertParcels("TBA336974854179", PKGS.slice(0, 1)))).toBe("Received");
  });
  it("USPS: the number matches the warehouse's 420+ZIP barcode", () => {
    const p = matchPrealertParcels("9361289677071030625484", [{ pkId: 3283, wr: "WR2352", code: "SWF001126", tracking: "420330159361289677071030625484" }]);
    expect(p.state).toBe("received");
  });
  it("only two words, for every customer", () => {
    expect(PREALERT_NOT_RECEIVED_LABEL).toBe("Waiting to match");
    for (const flagged of [false, true]) for (const consolidated of [false, true]) expect(prealertFacingStatus({ flagged, consolidated }).label).toBe("Waiting to match");
    expect(PARCEL_WAITING_HINT).toMatch(/check My Packages/);
    expect(PARCEL_WAITING_HINT).not.toMatch(/miami|trinidad|transit|customs|invoice/i);
  });
});

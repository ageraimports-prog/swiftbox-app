import { describe, expect, it } from "vitest";
import {
  addressLine2,
  MIAMI_ADDRESS,
  miamiAddressFields,
  miamiAddressText,
  OCEAN_ADDRESS,
  oceanAddressFields,
  oceanAddressLine2,
  oceanAddressText,
} from "./miami-address";

// Checkout-form order (Brent, 2026-10-26): Address line 1 = the street,
// Address line 2 = UNIT G36 SWIFT-####. Same seven as SwiftboxAdmin
// (customerAddressFields) and the website (miamiAddressFields).
describe("Miami address as checkout fields", () => {
  it("gives the seven fields, labelled, in form order", () => {
    expect(miamiAddressFields("Anika Ramlal", "\t18")).toEqual([
      ["Full name", "Anika Ramlal"],
      ["Address line 1", "6175 NW 167th ST STE G36"],
      ["Address line 2", "UNIT G36 SWIFT-0018"],
      ["City", "Hialeah"],
      ["State", "FL"],
      ["ZIP", "33015-4362"],
      ["Country", "United States"],
    ]);
  });

  it("pads the SWIFT code the way the website does", () => {
    expect(addressLine2("18")).toBe("UNIT G36 SWIFT-0018");
    expect(addressLine2("\t33843")).toBe("UNIT G36 SWIFT-33843");
  });

  it("copies one labelled field per line; ZIP is 33015-4362, never another +4", () => {
    const text = miamiAddressText("Anika Ramlal", "848");
    expect(text.split("\n")).toEqual([
      "Full name: Anika Ramlal",
      "Address line 1: 6175 NW 167th ST STE G36",
      "Address line 2: UNIT G36 SWIFT-0848",
      "City: Hialeah",
      "State: FL",
      "ZIP: 33015-4362",
      "Country: United States",
    ]);
    expect(text).not.toMatch(/33015-(?!4362)\d{4}/);
  });

  it("a blank name still gives a Full name field", () => {
    expect(miamiAddressFields("  ", "7")[0]).toEqual(["Full name", "Your full name"]);
  });
});

// The Ocean address (Brent, 2026-12-17): the SAME Hialeah Air warehouse as
// MIAMI_ADDRESS, told apart only by Address line 2's SEABOX-#### code
// (Air uses SWIFT-####).
describe("Ocean address as checkout fields", () => {
  it("gives the seven fields, labelled, in form order", () => {
    expect(oceanAddressFields("Anika Ramlal", "\t18")).toEqual([
      ["Full name", "Anika Ramlal"],
      ["Address line 1", "6175 NW 167th ST STE G36"],
      ["Address line 2", "UNIT G36 SEABOX-0018"],
      ["City", "Hialeah"],
      ["State", "FL"],
      ["ZIP", "33015-4362"],
      ["Country", "United States"],
    ]);
  });

  it("is the same street/city/state/ZIP as the Air address — they can't drift apart", () => {
    expect(OCEAN_ADDRESS.street).toBe(MIAMI_ADDRESS.street);
    expect(OCEAN_ADDRESS.city).toBe(MIAMI_ADDRESS.city);
    expect(OCEAN_ADDRESS.state).toBe(MIAMI_ADDRESS.state);
    expect(OCEAN_ADDRESS.zip).toBe(MIAMI_ADDRESS.zip);
    expect(OCEAN_ADDRESS.country).toBe(MIAMI_ADDRESS.country);
  });

  it("pads the code the same way as the Air address, but with SEABOX- not SWIFT-", () => {
    expect(oceanAddressLine2("18")).toBe("UNIT G36 SEABOX-0018");
    expect(oceanAddressLine2("\t33843")).toBe("UNIT G36 SEABOX-33843");
  });

  it("copies one labelled field per line", () => {
    const text = oceanAddressText("Anika Ramlal", "848");
    expect(text.split("\n")).toEqual([
      "Full name: Anika Ramlal",
      "Address line 1: 6175 NW 167th ST STE G36",
      "Address line 2: UNIT G36 SEABOX-0848",
      "City: Hialeah",
      "State: FL",
      "ZIP: 33015-4362",
      "Country: United States",
    ]);
  });

  it("a blank name still gives a Full name field", () => {
    expect(oceanAddressFields("  ", "7")[0]).toEqual(["Full name", "Your full name"]);
  });

  it("carries no Florida sales-tax wording (that's an Air-specific note, never Ocean)", () => {
    const text = oceanAddressText("Anika Ramlal", "18");
    expect(text).not.toMatch(/florida|sales tax/i);
  });
});

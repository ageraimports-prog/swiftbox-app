import { describe, expect, it } from "vitest";
import { wantsIosAppStrip } from "./IosAppStrip";
import { APP_STORE_URL, GOOGLE_PLAY_URL } from "@/lib/app-stores";
import { PLAY_STORE_URL } from "@/lib/install-env";

const IPHONE_SAFARI =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const IPHONE_CHROME =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1";
const IPHONE_INSTAGRAM =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0";
const ANDROID_CHROME =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";
const MAC_SAFARI =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15";

describe("Get the iPhone app strip", () => {
  it("shows in Safari on an iPhone (and an iPad)", () => {
    expect(wantsIosAppStrip(IPHONE_SAFARI, 5, false, null)).toBe(true);
    expect(wantsIosAppStrip(MAC_SAFARI, 5, false, null)).toBe(true);
  });

  it("never inside the App Store app (Capacitor)", () => {
    expect(wantsIosAppStrip(IPHONE_SAFARI, 5, true, null)).toBe(false);
  });

  it("not once dismissed", () => {
    expect(wantsIosAppStrip(IPHONE_SAFARI, 5, false, "1")).toBe(false);
  });

  it("not in other iPhone browsers, in-app browsers, Android or a computer", () => {
    expect(wantsIosAppStrip(IPHONE_CHROME, 5, false, null)).toBe(false);
    expect(wantsIosAppStrip(IPHONE_INSTAGRAM, 5, false, null)).toBe(false);
    expect(wantsIosAppStrip(ANDROID_CHROME, 5, false, null)).toBe(false);
    expect(wantsIosAppStrip(MAC_SAFARI, 0, false, null)).toBe(false);
  });

  it("store links come from the one constants file", () => {
    expect(APP_STORE_URL).toBe("https://apps.apple.com/app/id6842314086");
    expect(PLAY_STORE_URL).toBe(GOOGLE_PLAY_URL);
    expect(GOOGLE_PLAY_URL).toBe("https://play.google.com/store/apps/details?id=com.swiftboxtt.app");
  });
});

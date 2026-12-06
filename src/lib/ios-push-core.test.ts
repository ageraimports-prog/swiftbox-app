import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import * as core from "./ios-push-core";
import {
  apnsCookieValue,
  isMissingApnsTable,
  normalizeApnsEnvironment,
  normalizeApnsToken,
  parseApnsCookie,
  safePushTarget,
} from "./ios-push-core";

const TOKEN = "a".repeat(64);
const ORIGIN = "https://app.swiftboxtt.com";

describe("APNs device token", () => {
  it("accepts 64+ hex, lower-cases and trims", () => {
    expect(normalizeApnsToken(` ${"AB".repeat(32)} `)).toBe("ab".repeat(32));
    expect(normalizeApnsToken("f".repeat(160))).toBe("f".repeat(160));
  });
  it("refuses anything else", () => {
    for (const bad of [null, undefined, 42, "", "abc", "g".repeat(64), "a".repeat(63), "a".repeat(201), `${TOKEN}'--`]) {
      expect(normalizeApnsToken(bad)).toBeNull();
    }
  });
  it("environment defaults to production", () => {
    expect(normalizeApnsEnvironment("sandbox")).toBe("sandbox");
    expect(normalizeApnsEnvironment("production")).toBe("production");
    expect(normalizeApnsEnvironment("anything")).toBe("production");
    expect(normalizeApnsEnvironment(undefined)).toBe("production");
  });
});

describe("sb_apns cookie", () => {
  it("round-trips user + token", () => {
    expect(parseApnsCookie(apnsCookieValue(1752, TOKEN))).toEqual({ userId: 1752, token: TOKEN });
  });
  it("rejects tampered or empty values", () => {
    for (const bad of [null, "", ":" + TOKEN, "0:" + TOKEN, "-3:" + TOKEN, "x:" + TOKEN, "12:", "12:nothex", TOKEN]) {
      expect(parseApnsCookie(bad)).toBeNull();
    }
  });
});

describe("where a tapped notification may open", () => {
  it("same-origin dashboard and account pages only", () => {
    expect(safePushTarget("/dashboard/packages/123", ORIGIN)).toBe("/dashboard/packages/123");
    expect(safePushTarget("/dashboard/invoices?pay=1", ORIGIN)).toBe("/dashboard/invoices?pay=1");
    expect(safePushTarget(`${ORIGIN}/dashboard/notices`, ORIGIN)).toBe("/dashboard/notices");
    expect(safePushTarget("/dashboard/account", ORIGIN)).toBe("/dashboard/account");
  });
  it("ignores other hosts, schemes and tricks", () => {
    for (const bad of [
      "https://evil.com/dashboard",
      "https://app.swiftboxtt.com.evil.com/dashboard",
      "http://app.swiftboxtt.com/dashboard", // different origin (scheme)
      "//evil.com/dashboard",
      "/\\evil.com",
      "javascript:alert(1)",
      "tel:18686093000",
      "/login",
      "/api/logout",
      "/dashboard/../login",
      "",
      42,
      null,
    ]) {
      expect(safePushTarget(bad, ORIGIN)).toBeNull();
    }
  });
});

describe("degrades before admin migration 123", () => {
  it("recognises only the missing-table error", () => {
    expect(isMissingApnsTable(new Error("Bridge error: Table 'swiftbox_dev.swiftbox_apns_tokens' doesn't exist"))).toBe(true);
    expect(isMissingApnsTable(new Error("Bridge error: Table 'x.users' doesn't exist"))).toBe(false);
    expect(isMissingApnsTable(new Error("Bridge HTTP 500"))).toBe(false);
  });
});

describe("copy rules", () => {
  it("no prices, places, timings or counts in the iPhone notification copy", () => {
    const text = Object.entries(core)
      .filter(([k, v]) => k.startsWith("PUSH_") && typeof v === "string")
      .map(([, v]) => v as string)
      .join("\n");
    expect(text.length).toBeGreaterThan(50);
    expect(text).not.toMatch(/TT\$|US\$|\$\d|\d/);
    expect(text).not.toMatch(/Miami|Trinidad|warehouse|held|hold|days?\b|hours?\b/i);
  });
});

describe("Capacitor stays out of the server and off the web", () => {
  it("only native-push.ts imports Capacitor, and only lazily", () => {
    const src = readFileSync("src/lib/native-push.ts", "utf8");
    expect(src).not.toMatch(/^import[^\n]*@capacitor/m);
    expect(src).toMatch(/import\("@capacitor\/push-notifications"\)/);
    expect(readFileSync("src/lib/ios-push-core.ts", "utf8")).not.toMatch(/@capacitor/);
    expect(readFileSync("src/lib/ios-push.ts", "utf8")).not.toMatch(/@capacitor/);
  });
  it("permission is requested in exactly one place", () => {
    const src = readFileSync("src/lib/native-push.ts", "utf8");
    expect(src.match(/requestPermissions\(/g)?.length).toBe(1);
    expect(src.slice(src.indexOf("export async function enableNativePush"))).toMatch(/requestPermissions\(/);
    for (const f of ["src/components/NativePushBridge.tsx", "src/components/NativePushCard.tsx", "src/components/NativePushToggle.tsx"]) {
      expect(readFileSync(f, "utf8")).not.toMatch(/requestPermissions/);
    }
  });
});

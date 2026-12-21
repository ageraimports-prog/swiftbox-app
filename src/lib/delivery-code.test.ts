import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("./db", () => ({ query: vi.fn() }));

import { query } from "./db";
import { parseDeliveryCode } from "./delivery-code-core";
import { listMyDeliveryCodes, sendDeliveryCodeToAdmin, whenInTrinidad } from "./delivery-code";

function answer(status: number, body: unknown) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status }));
}

describe("delivery codes", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.mocked(query).mockReset();
  });

  it("cleans a tracking number and code, and refuses bad ones per field", () => {
    expect(parseDeliveryCode({ tracking: " tba 1234-5678 9012 ", code: " 706 239 " })).toEqual({
      ok: true,
      value: { tracking: "TBA123456789012", code: "706239" },
    });
    const bad = parseDeliveryCode({ tracking: "abc", code: "1" });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(Object.keys(bad.errors).sort()).toEqual(["code", "tracking"]);
  });

  it("hands the code to the admin with the consolidation key and the session's user id", async () => {
    vi.stubEnv("CONSOLIDATION_HOOK_KEY", "k".repeat(30));
    const f = answer(200, { ok: true, id: 7, emailed: true, repeat: false });
    vi.stubGlobal("fetch", f);
    expect(await sendDeliveryCodeToAdmin(42, "TBA123456789012", "706239")).toEqual({ ok: true, repeat: false });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://admin.swiftboxtt.com/api/delivery-codes");
    expect((init.headers as Record<string, string>)["x-consolidation-key"]).toBe("k".repeat(30));
    expect(JSON.parse(String(init.body))).toEqual({ userId: 42, tracking: "TBA123456789012", code: "706239" });
  });

  it("a code saved whose email failed is still ok for the customer", async () => {
    vi.stubEnv("CONSOLIDATION_HOOK_KEY", "k".repeat(30));
    vi.stubGlobal("fetch", answer(200, { ok: true, id: 8, emailed: false, repeat: false }));
    expect((await sendDeliveryCodeToAdmin(42, "TBA123456789012", "706239")).ok).toBe(true);
  });

  it("anything else from the admin is never 'ok'", async () => {
    vi.stubEnv("CONSOLIDATION_HOOK_KEY", "k".repeat(30));
    vi.stubGlobal("fetch", answer(503, { ok: false, notReady: true }));
    expect(await sendDeliveryCodeToAdmin(1, "TBA123456789012", "706239")).toMatchObject({ ok: false, kind: "not_ready" });
    vi.stubGlobal("fetch", answer(429, { ok: false, error: "Too many" }));
    expect(await sendDeliveryCodeToAdmin(1, "TBA123456789012", "706239")).toMatchObject({ ok: false, kind: "too_many" });
    vi.stubGlobal("fetch", answer(500, { ok: false }));
    expect(await sendDeliveryCodeToAdmin(1, "TBA123456789012", "706239")).toMatchObject({ ok: false, kind: "failed" });
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("down"); }));
    expect(await sendDeliveryCodeToAdmin(1, "TBA123456789012", "706239")).toMatchObject({ ok: false, kind: "failed" });
    vi.stubEnv("CONSOLIDATION_HOOK_KEY", "");
    expect(await sendDeliveryCodeToAdmin(1, "TBA123456789012", "706239")).toMatchObject({ ok: false, kind: "failed" });
  });

  it("the list is scoped to the customer and a missing table reads as not ready", async () => {
    vi.mocked(query).mockResolvedValueOnce([{ id: 3, tracking: "TBA1", code: "111222", created_at: "2026-12-21 15:56:17" }] as never);
    expect(await listMyDeliveryCodes(42)).toEqual({ ready: true, rows: [{ id: 3, tracking: "TBA1", code: "111222", when: "21 Dec, 11:56 am" }] });
    const [sql, params] = vi.mocked(query).mock.calls[0];
    expect(String(sql)).toContain("user_id = :userId");
    expect(params).toEqual({ userId: 42 });
    vi.mocked(query).mockRejectedValueOnce(new Error("Bridge error: Table 'x.swiftbox_delivery_codes' doesn't exist"));
    expect(await listMyDeliveryCodes(42)).toEqual({ ready: false, rows: [] });
  });

  it("Trinidad time is UTC-4", () => {
    expect(whenInTrinidad("2026-12-22 02:05:00")).toBe("21 Dec, 10:05 pm");
    expect(whenInTrinidad("junk")).toBe("");
  });

  it("the app never writes the table and the route takes the user from the session only", () => {
    const lib = readFileSync(path.resolve(__dirname, "delivery-code.ts"), "utf8");
    expect(/INSERT|UPDATE|DELETE/.test(lib.replace(/\/\*[\s\S]*?\*\//g, ""))).toBe(false);
    const route = readFileSync(path.resolve(__dirname, "../app/api/delivery-code/route.ts"), "utf8");
    expect(route).toContain("sendDeliveryCodeToAdmin(session.id");
    expect(route).not.toMatch(/body\??\.userId/);
  });

  it("the parsing rules match the admin's when the checkouts sit side by side", () => {
    const admin = path.resolve(__dirname, "../../../swiftbox-admin/lib/delivery-codes-core.ts");
    const alt = path.resolve(__dirname, "../../../SwiftboxAdmin/lib/delivery-codes-core.ts");
    const file = existsSync(admin) ? admin : existsSync(alt) ? alt : null;
    if (!file) return;
    const body = (s: string) => s.slice(s.indexOf("export const DELIVERY_CODE_TABLE")).split("/* ------------------------------- EMAIL")[0].trim();
    expect(body(readFileSync(path.resolve(__dirname, "delivery-code-core.ts"), "utf8"))).toBe(body(readFileSync(file, "utf8")));
  });
});

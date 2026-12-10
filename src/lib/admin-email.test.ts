import { afterEach, describe, expect, it, vi } from "vitest";
import { sendEmailViaAdmin } from "./admin-email";

describe("sendEmailViaAdmin (the app's emails go through the admin's Resend)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("posts the email with the key and a request id; ok only when the admin says ok", async () => {
    vi.stubEnv("CONSOLIDATION_HOOK_KEY", "k".repeat(30));
    const f = vi.fn(async () => new Response(JSON.stringify({ ok: true, id: "re_9" }), { status: 200 }));
    vi.stubGlobal("fetch", f);
    const r = await sendEmailViaAdmin({ kind: "deletion_ack", to: "a@b.co", subject: "S", html: "<p>x</p>" });
    expect(r).toEqual({ ok: true, id: "re_9" });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://admin.swiftboxtt.com/api/account/app-email");
    expect((init.headers as Record<string, string>)["x-consolidation-key"]).toBe("k".repeat(30));
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({ kind: "deletion_ack", to: "a@b.co", subject: "S" });
    expect(body.requestId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("a refused send, a bad answer or no admin is never ok", async () => {
    vi.stubEnv("CONSOLIDATION_HOOK_KEY", "k".repeat(30));
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ok: false, error: "rejected: domain" }), { status: 502 })));
    expect((await sendEmailViaAdmin({ kind: "bfm_staff_alert", to: "info@swiftboxtt.com", subject: "S", text: "t" })).ok).toBe(false);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>", { status: 200 })));
    expect((await sendEmailViaAdmin({ kind: "bfm_staff_alert", to: "info@swiftboxtt.com", subject: "S", text: "t" })).ok).toBe(false);
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("ECONNRESET"); }));
    expect((await sendEmailViaAdmin({ kind: "bfm_staff_alert", to: "info@swiftboxtt.com", subject: "S", text: "t" })).ok).toBe(false);
    vi.stubEnv("CONSOLIDATION_HOOK_KEY", "");
    expect((await sendEmailViaAdmin({ kind: "bfm_staff_alert", to: "info@swiftboxtt.com", subject: "S", text: "t" })).ok).toBe(false);
  });
});

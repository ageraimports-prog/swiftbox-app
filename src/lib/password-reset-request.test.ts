import { afterEach, describe, expect, it, vi } from "vitest";
import { requestPasswordResetEmail } from "./password-reset-request";

function answer(status: number, body: unknown) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status }));
}

describe("requestPasswordResetEmail (the admin sends resets through Resend)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("posts the address to the admin with the consolidation key", async () => {
    vi.stubEnv("CONSOLIDATION_HOOK_KEY", "k".repeat(30));
    const f = answer(200, { ok: true, status: "sent" });
    vi.stubGlobal("fetch", f);
    expect(await requestPasswordResetEmail("a@b.co")).toEqual({ outcome: "sent" });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://admin.swiftboxtt.com/api/account/password-reset");
    expect((init.headers as Record<string, string>)["x-consolidation-key"]).toBe("k".repeat(30));
    expect(JSON.parse(String(init.body))).toEqual({ email: "a@b.co" });
  });

  it("a send the admin could not make is 'not_sent', never 'sent'", async () => {
    vi.stubEnv("CONSOLIDATION_HOOK_KEY", "k".repeat(30));
    vi.stubGlobal("fetch", answer(502, { ok: false, code: "NOT_SENT", error: "The reset email was not sent: rejected" }));
    expect(await requestPasswordResetEmail("a@b.co")).toEqual({ outcome: "not_sent", detail: "The reset email was not sent: rejected" });
  });

  it("no account, too soon, unreachable", async () => {
    vi.stubEnv("CONSOLIDATION_HOOK_KEY", "k".repeat(30));
    vi.stubGlobal("fetch", answer(200, { ok: true, status: "no_account" }));
    expect((await requestPasswordResetEmail("a@b.co")).outcome).toBe("no_account");
    vi.stubGlobal("fetch", answer(429, { ok: false, code: "TOO_SOON" }));
    expect((await requestPasswordResetEmail("a@b.co")).outcome).toBe("too_soon");
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("ECONNRESET"); }));
    expect((await requestPasswordResetEmail("a@b.co")).outcome).toBe("unreachable");
    vi.stubGlobal("fetch", answer(401, { ok: false, error: "Unauthorized" }));
    expect((await requestPasswordResetEmail("a@b.co")).outcome).toBe("unreachable");
  });

  it("no key → unreachable, nothing sent", async () => {
    vi.stubEnv("CONSOLIDATION_HOOK_KEY", "");
    const f = answer(200, {});
    vi.stubGlobal("fetch", f);
    expect((await requestPasswordResetEmail("a@b.co")).outcome).toBe("unreachable");
    expect(f).not.toHaveBeenCalled();
  });
});

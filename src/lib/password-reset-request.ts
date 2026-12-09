import "server-only";

/**
 * Asks the admin to send a password reset email (2026-12-09). The admin owns
 * the send: it writes the password_resets row (this app's lib/reset-token.ts
 * shape, 60 minutes) and sends through Resend from no-reply@news.swiftboxtt.com,
 * so a cPanel mailbox password change can't stop resets again.
 *
 * POST {ADMIN_URL}/api/account/password-reset, header x-consolidation-key =
 * CONSOLIDATION_HOOK_KEY (the key this app already uses for the admin's
 * Consolidated Billing routes). Never throws; never logs the address.
 */
export type ResetRequestOutcome =
  | { outcome: "sent" }
  | { outcome: "no_account" }
  | { outcome: "too_soon" }
  | { outcome: "not_sent"; detail: string }
  | { outcome: "unreachable"; detail: string };

export async function requestPasswordResetEmail(email: string): Promise<ResetRequestOutcome> {
  const key = process.env.CONSOLIDATION_HOOK_KEY ?? "";
  if (!key) return { outcome: "unreachable", detail: "CONSOLIDATION_HOOK_KEY is not set" };
  const base = (process.env.ADMIN_URL || "https://admin.swiftboxtt.com").replace(/\/+$/, "");
  try {
    const res = await fetch(`${base}/api/account/password-reset`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-consolidation-key": key },
      body: JSON.stringify({ email }),
      signal: AbortSignal.timeout(25_000),
      cache: "no-store",
    });
    const data = (await res.json().catch(() => ({}))) as { status?: string; code?: string; error?: string };
    if (res.ok && data.status === "sent") return { outcome: "sent" };
    if (res.ok && data.status === "no_account") return { outcome: "no_account" };
    if (res.status === 429) return { outcome: "too_soon" };
    if (res.status === 502) return { outcome: "not_sent", detail: String(data.error ?? "refused").slice(0, 250) };
    return { outcome: "unreachable", detail: `admin answered ${res.status} ${String(data.error ?? "").slice(0, 200)}` };
  } catch (e) {
    return { outcome: "unreachable", detail: e instanceof Error ? e.message.slice(0, 200) : String(e) };
  }
}

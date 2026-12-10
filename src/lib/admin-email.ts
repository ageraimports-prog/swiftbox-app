import "server-only";
import { randomUUID } from "node:crypto";

/**
 * The app's emails, sent by the ADMIN through Resend (2026-12-09) — from
 * no-reply@news.swiftboxtt.com, replies to info@swiftboxtt.com. Until then the
 * app sent them over the cPanel info@ mailbox; its password changed on 4 Dec
 * and every send failed with 535. The app now holds no mailbox login.
 *
 * POST {ADMIN_URL}/api/account/app-email, header x-consolidation-key =
 * CONSOLIDATION_HOOK_KEY. The admin fixes who each kind may go to
 * (lib/app-email-relay-core.ts there). ok=true ONLY when Resend accepted the
 * email. Never throws; never logs an address.
 */
export type AdminEmailKind = "deletion_support" | "deletion_ack" | "bfm_staff_alert";

export type AdminEmailResult = { ok: true; id: string } | { ok: false; error: string };

export async function sendEmailViaAdmin(m: {
  kind: AdminEmailKind;
  to: string;
  subject: string;
  html?: string;
  text?: string;
  replyTo?: string;
}): Promise<AdminEmailResult> {
  const key = process.env.CONSOLIDATION_HOOK_KEY ?? "";
  if (!key) return { ok: false, error: "CONSOLIDATION_HOOK_KEY is not set" };
  const base = (process.env.ADMIN_URL || "https://admin.swiftboxtt.com").replace(/\/+$/, "");
  try {
    const res = await fetch(`${base}/api/account/app-email`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-consolidation-key": key },
      body: JSON.stringify({ ...m, requestId: randomUUID() }),
      signal: AbortSignal.timeout(25_000),
      cache: "no-store",
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; id?: string; error?: string };
    if (res.ok && data.ok === true) return { ok: true, id: String(data.id ?? "") };
    return { ok: false, error: `admin answered ${res.status}: ${String(data.error ?? "no reason").slice(0, 200)}` };
  } catch (e) {
    return { ok: false, error: `admin unreachable: ${e instanceof Error ? e.message.slice(0, 200) : String(e)}` };
  }
}

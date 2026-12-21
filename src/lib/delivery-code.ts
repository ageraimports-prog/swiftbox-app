import "server-only";
import { query } from "./db";
import { DELIVERY_CODE_TABLE } from "./delivery-code-core";

/**
 * Delivery codes — the app's server half (Brent, 2026-12-21).
 *
 * The app NEVER writes the table. A code the signed-in customer enters is handed
 * to the admin (POST {ADMIN_URL}/api/delivery-codes, header x-consolidation-key =
 * CONSOLIDATION_HOOK_KEY), which saves it and emails the warehouse. This file only
 * READS the customer's own rows (every query scoped to their users.id) so the
 * page can list what they sent. Until the admin's migration 129 has run the table
 * is missing: `ready: false`, the dashboard card is hidden and the page says so.
 * Never logs a code.
 */

export type MyDeliveryCode = { id: number; tracking: string; code: string; when: string };
export type MyDeliveryCodes = { ready: boolean; rows: MyDeliveryCode[] };

/** "21 Dec, 11:56 am" Trinidad time (UTC-4, no daylight saving) from a stored UTC DATETIME. */
export function whenInTrinidad(utc: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(utc ?? "");
  if (!m) return "";
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] - 4, +m[5]));
  const mon = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()];
  const h24 = d.getUTCHours();
  const h = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${d.getUTCDate()} ${mon}, ${h}:${String(d.getUTCMinutes()).padStart(2, "0")} ${h24 < 12 ? "am" : "pm"}`;
}

export async function listMyDeliveryCodes(userId: number): Promise<MyDeliveryCodes> {
  try {
    const rows = await query<{ id: number; tracking: string; code: string; created_at: string }>(
      `SELECT id, tracking, code, created_at FROM ${DELIVERY_CODE_TABLE} WHERE user_id = :userId ORDER BY id DESC LIMIT 10`,
      { userId }
    );
    return {
      ready: true,
      rows: rows.map((r) => ({ id: Number(r.id), tracking: String(r.tracking), code: String(r.code), when: whenInTrinidad(String(r.created_at ?? "")) })),
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/doesn't exist|does not exist|no such table|1146/i.test(msg)) return { ready: false, rows: [] };
    throw e;
  }
}

export type SendDeliveryCodeResult =
  | { ok: true; repeat: boolean }
  | { ok: false; kind: "invalid"; errors: { tracking?: string; code?: string } }
  | { ok: false; kind: "not_ready" | "too_many" | "failed"; error: string };

export const DELIVERY_CODE_FAILED = "We couldn't save your code just now. Please try again, or send it to us on WhatsApp.";
export const DELIVERY_CODE_NOT_READY = "Delivery codes aren't available in the app yet. Please send your code to us on WhatsApp.";

/** Hand a parsed code to the admin. ok ONLY when the admin answered that it is saved. Never throws. */
export async function sendDeliveryCodeToAdmin(userId: number, tracking: string, code: string): Promise<SendDeliveryCodeResult> {
  const key = process.env.CONSOLIDATION_HOOK_KEY ?? "";
  if (!key) return { ok: false, kind: "failed", error: DELIVERY_CODE_FAILED };
  const base = (process.env.ADMIN_URL || "https://admin.swiftboxtt.com").replace(/\/+$/, "");
  try {
    const res = await fetch(`${base}/api/delivery-codes`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-consolidation-key": key },
      body: JSON.stringify({ userId, tracking, code }),
      signal: AbortSignal.timeout(40_000),
      cache: "no-store",
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      repeat?: boolean;
      error?: string;
      notReady?: boolean;
      errors?: { tracking?: string; code?: string };
    };
    if (res.ok && data.ok === true) return { ok: true, repeat: data.repeat === true };
    if (res.status === 400 && data.errors) return { ok: false, kind: "invalid", errors: data.errors };
    if (res.status === 503 && data.notReady) return { ok: false, kind: "not_ready", error: DELIVERY_CODE_NOT_READY };
    if (res.status === 429) return { ok: false, kind: "too_many", error: String(data.error || "Too many codes in the last hour. Please message us on WhatsApp.") };
    console.error(`[delivery-code] admin answered ${res.status}`);
    return { ok: false, kind: "failed", error: DELIVERY_CODE_FAILED };
  } catch (e) {
    console.error(`[delivery-code] admin unreachable: ${e instanceof Error ? e.message.slice(0, 200) : String(e)}`);
    return { ok: false, kind: "failed", error: DELIVERY_CODE_FAILED };
  }
}

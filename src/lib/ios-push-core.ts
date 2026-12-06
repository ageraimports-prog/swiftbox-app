/**
 * Native iPhone push (APNs) — the pure rules the customer app needs. No I/O, so
 * the browser (NativePushBridge) and the server routes share them; tested in
 * ios-push-core.test.ts.
 *
 * The iPhone app (SwiftboxIOS, Capacitor) loads this site; inside it the
 * Capacitor bridge hands the web page an APNs device token, which the page sends
 * to /api/push/ios-token. SwiftboxAdmin sends the pushes (its lib/apns.ts) to the
 * tokens stored in `swiftbox_apns_tokens` (admin migration 123). Browsers and the
 * Android app never reach any of this.
 */
import { safeNext } from "./next-path";

/** Table written here and read by the admin's sender (admin migration 123). */
export const APNS_TOKEN_TABLE = "swiftbox_apns_tokens";

/**
 * Cookie that remembers which device token THIS WebView turned on, and for whom:
 * `<users.id>:<token>`. httpOnly; set only by an explicit Enable. Logout reads it to
 * delete the token, and a silent refresh on app start is accepted only while it
 * names the signed-in customer — so a different customer signing in on the same
 * iPhone is never subscribed without tapping Enable.
 */
export const APNS_COOKIE = "sb_apns";

/** An APNs device token: hex, 32 bytes today (64 chars); room for longer ones. */
export function normalizeApnsToken(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const t = raw.trim().toLowerCase();
  return /^[0-9a-f]{64,200}$/.test(t) ? t : null;
}

export type ApnsEnvironment = "production" | "sandbox";

/** TestFlight and App Store builds are 'production'; only an Xcode debug build is 'sandbox'. */
export function normalizeApnsEnvironment(raw: unknown): ApnsEnvironment {
  return raw === "sandbox" ? "sandbox" : "production";
}

export function apnsCookieValue(userId: number, token: string): string {
  return `${userId}:${token}`;
}

export function parseApnsCookie(raw: string | null | undefined): { userId: number; token: string } | null {
  if (!raw) return null;
  const i = raw.indexOf(":");
  if (i <= 0) return null;
  const userId = Number(raw.slice(0, i));
  const token = normalizeApnsToken(raw.slice(i + 1));
  if (!Number.isInteger(userId) || userId <= 0 || !token) return null;
  return { userId, token };
}

/**
 * Where a tapped notification may take the customer: a same-origin page under
 * /dashboard or /account (the login `next` rule). Anything else — another host, a
 * scheme, a relative trick — is ignored and the app simply opens.
 */
export function safePushTarget(raw: unknown, origin: string): string | null {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 300) return null;
  let path = raw.trim();
  if (/^[a-z][a-z0-9+.-]*:/i.test(path)) {
    try {
      const u = new URL(path);
      if (u.origin !== origin) return null;
      path = u.pathname + u.search + u.hash;
    } catch {
      return null;
    }
  }
  return safeNext(path);
}

/* ---- Copy (iPhone app only). Short; no prices, places, timings or counts. ---- */
export const PUSH_CARD_TITLE = "Get delivery updates";
export const PUSH_CARD_TEXT = "Turn on notifications to hear from us on this iPhone when there's news about your packages.";
export const PUSH_ENABLE = "Enable";
export const PUSH_NOT_NOW = "Not now";
export const PUSH_TOGGLE_LABEL = "Notifications on this iPhone";
export const PUSH_TOGGLE_ON_TEXT = "You'll get updates about your packages on this iPhone.";
export const PUSH_TOGGLE_OFF_TEXT = "Turn on to get updates about your packages on this iPhone.";
export const PUSH_DENIED_TEXT =
  "Notifications are switched off for Swiftbox on this iPhone. To allow them, open Settings, tap Swiftbox, then Notifications.";
export const PUSH_FAILED_TEXT = "Couldn't change notifications right now. Please try again.";

/** A bridge error that only means "migration 123 has not run yet". */
export function isMissingApnsTable(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : String(e);
  return /swiftbox_apns_tokens/i.test(msg) && /doesn't exist|no such table/i.test(msg);
}

/**
 * Delivery codes — pure rules (Brent, 2026-12-21). No DB, no network.
 *
 * Some carriers (Amazon above all) hand the parcel over at the Miami warehouse
 * only against a one-time code they send to the CUSTOMER. The customer enters
 * the tracking number and the code in the app (or staff enter it on the
 * customer's page); the admin stores it in `swiftbox_delivery_codes`
 * (migration 129) and emails it to the warehouse at once.
 *
 * CODE-IDENTICAL with the parsing half (everything above "EMAIL") of the admin's
 * `lib/delivery-codes-core.ts`, apart from this paragraph — change both together.
 */

export const DELIVERY_CODE_TABLE = "swiftbox_delivery_codes";

export const TRACKING_MIN = 6;
export const TRACKING_MAX = 60;
export const CODE_MIN = 3;
export const CODE_MAX = 12;

/** A customer may send this many codes in an hour; more is a mistake or abuse. */
export const DELIVERY_CODES_PER_HOUR = 12;
/** The same tracking + code again inside this many minutes is a double tap, not a new code. */
export const DELIVERY_CODE_REPEAT_MINUTES = 10;

export type DeliveryCodeInput = { tracking: string; code: string };
export type DeliveryCodeParse =
  | { ok: true; value: DeliveryCodeInput }
  | { ok: false; errors: { tracking?: string; code?: string } };

/** Spaces and dashes out, capitals — how a tracking number is compared everywhere. */
export function cleanTracking(v: unknown): string {
  return typeof v === "string" ? v.replace(/[\s\-_.]+/g, "").toUpperCase().slice(0, 200) : "";
}

/** Spaces and dashes out; a code keeps its own case (some carriers use letters). */
export function cleanCode(v: unknown): string {
  return typeof v === "string" ? v.replace(/[\s\-]+/g, "").slice(0, 200) : "";
}

export function parseDeliveryCode(body: unknown): DeliveryCodeParse {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const tracking = cleanTracking(b.tracking);
  const code = cleanCode(b.code);
  const errors: { tracking?: string; code?: string } = {};
  if (!tracking) errors.tracking = "Enter the tracking number.";
  else if (!/^[A-Z0-9]+$/.test(tracking)) errors.tracking = "A tracking number has only letters and numbers.";
  else if (tracking.length < TRACKING_MIN || tracking.length > TRACKING_MAX)
    errors.tracking = "That doesn't look like a tracking number. Check it and try again.";
  if (!code) errors.code = "Enter the delivery code.";
  else if (!/^[A-Za-z0-9]+$/.test(code)) errors.code = "A delivery code has only letters and numbers.";
  else if (code.length < CODE_MIN || code.length > CODE_MAX)
    errors.code = "That doesn't look like a delivery code. Check it and try again.";
  else if (code.toUpperCase() === tracking) errors.code = "That is the tracking number. Enter the delivery code the store sent you.";
  if (errors.tracking || errors.code) return { ok: false, errors };
  return { ok: true, value: { tracking, code } };
}

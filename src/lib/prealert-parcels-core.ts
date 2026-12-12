/**
 * One pre-alert, number by number (Brent, 2026-12-12). PURE, no I/O.
 * CODE-IDENTICAL in SwiftboxApp src/lib/prealert-parcels-core.ts — change both together.
 *
 * A customer may type several tracking numbers into one pre-alert (PA-894: four
 * Amazon parcels). Each number is matched to the customer's packages on its own
 * (lib/tracking.ts: `trackingNumbersIn` splits, `trackingsMatch` is the same-parcel
 * rule, USPS 420+ZIP and FedEx barcodes included). The pre-alert is RECEIVED only
 * when every number is matched; some = PARTIAL; none = WAITING.
 *
 * What a CUSTOMER may read about a pre-alert is only ever "Received" (optionally
 * "Received X of Y") or "Waiting to match" — never a place, transit, customs or
 * invoice state, Consolidated Billing or not. The matched package is named by its
 * reference (the Airdrop SWF code, else the WR) and its description.
 */

import { trackingNumbersIn, trackingsMatch } from "./tracking";

export type ParcelPackage = {
  pkId: number;
  wr: string;
  /** The Airdrop package code (SWF…), when there is one. */
  code?: string | null;
  description?: string | null;
  tracking: string | null;
  cancelled?: boolean;
};

export type ParcelMatch = { pkId: number; wr: string; ref: string; description: string };
export type ParcelLine = { number: string; match: ParcelMatch | null };
export type PrealertParcelState = "received" | "partial" | "waiting" | "no_number";
export type PrealertParcels = { numbers: ParcelLine[]; matched: number; total: number; state: PrealertParcelState };

export const PARCEL_RECEIVED_LABEL = "Received";
export const PARCEL_WAITING_LABEL = "Waiting to match"; // = PREALERT_NOT_RECEIVED_LABEL
export { PREALERT_WAITING_HINT as PARCEL_WAITING_HINT } from "./customer-facing-status-core";

/** The whole pre-alert's state from its counts. */
export function parcelStateOf(matched: number, total: number): PrealertParcelState {
  if (total <= 0) return "no_number";
  if (matched >= total) return "received";
  return matched > 0 ? "partial" : "waiting";
}

/** The package a number names: same parcel, a live package before a cancelled one, newest first. */
function packageFor(number: string, packages: ParcelPackage[]): ParcelPackage | null {
  const hits = packages.filter((p) => p.tracking && trackingsMatch(number, p.tracking));
  if (!hits.length) return null;
  hits.sort((a, b) => Number(!!a.cancelled) - Number(!!b.cancelled) || b.pkId - a.pkId);
  return hits[0];
}

/** `packages` must be THIS customer's packages only — a match never crosses customers. */
export function matchPrealertParcels(field: unknown, packages: ParcelPackage[]): PrealertParcels {
  const numbers: ParcelLine[] = trackingNumbersIn(field).map((number) => {
    const p = packageFor(number, packages);
    return {
      number,
      match: p
        ? {
            pkId: p.pkId,
            wr: String(p.wr ?? "").trim(),
            ref: String(p.code || p.wr || "").trim(),
            description: String(p.description ?? "").replace(/\s+/g, " ").trim().toUpperCase(),
          }
        : null,
    };
  });
  const matched = numbers.filter((n) => n.match).length;
  return { numbers, matched, total: numbers.length, state: parcelStateOf(matched, numbers.length) };
}

/** "Received", "Received 2 of 4" or "Waiting to match" — the only words a customer sees. */
export function parcelStatusLabel(p: { matched: number; total: number }): string {
  const state = parcelStateOf(p.matched, p.total);
  if (state === "received") return p.total > 1 ? `${PARCEL_RECEIVED_LABEL} ${p.matched} of ${p.total}` : PARCEL_RECEIVED_LABEL;
  if (state === "partial") return `${PARCEL_RECEIVED_LABEL} ${p.matched} of ${p.total}`;
  return PARCEL_WAITING_LABEL;
}

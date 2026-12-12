import "server-only";
import { query } from "@/lib/db";
import { packageCancelledColumnSql } from "@/lib/customer-facing-status-core";
import { matchPrealertParcels, parcelStatusLabel, PARCEL_WAITING_HINT, type ParcelPackage, type PrealertParcelState } from "@/lib/prealert-parcels-core";

/**
 * A customer's pre-alerts, number by number (Brent, 2026-12-12). A customer may type
 * several tracking numbers into one pre-alert; each is matched to their packages on
 * its own with THE same-parcel rule (src/lib/tracking.ts, code-identical with the
 * admin) — worked out live on every read, nothing stored here.
 *
 * What the customer reads is ONLY "Received" / "Received X of Y" / "Waiting to match"
 * (+ the hint under waiting) — never a place, transit, customs or invoice state, for
 * any customer (Consolidated Billing or not). A matched number names its package by
 * its SWF code (else WR) and description. Session user only.
 */

export type PrealertNumberOut = { number: string; received: boolean; ref: string | null; description: string | null };

export type PrealertParcelsOut = {
  state: PrealertParcelState;
  matched: number;
  total: number;
  /** "Received", "Received 2 of 4" or "Waiting to match". */
  label: string;
  numbers: PrealertNumberOut[];
  /** Shown under "Waiting to match" (and a partly received pre-alert). */
  hint: string | null;
};

/** The session customer's packages — the only ones their pre-alerts may match. */
export async function customerParcelPackages(userId: number): Promise<ParcelPackage[]> {
  const code =
    process.env.AIRDROP_SCHEMA_READY === "true"
      ? "(SELECT a.package_code FROM swiftbox_airdrop_packages a WHERE a.pk_id = p.pk_id AND a.organization_id = p.airdrop_org_id AND a.external_id = p.airdrop_package_id AND a.state = 'synced' LIMIT 1)"
      : "NULL";
  const rows = await query<{ pk_id: number; wr: string | null; tracking: string | null; commodities: string | null; code: string | null; cancelled: number }>(
    `SELECT p.pk_id, p.wr, p.tracking, p.commodities, ${code} AS code, ${packageCancelledColumnSql("p.pk_id")} AS cancelled
       FROM mod_packages p
      WHERE p.user_id = :userId AND LENGTH(TRIM(p.tracking)) > 0`,
    { userId }
  );
  return rows.map((r) => ({ pkId: Number(r.pk_id), wr: String(r.wr ?? ""), code: r.code, description: r.commodities, tracking: r.tracking, cancelled: Number(r.cancelled) === 1 }));
}

/** One pre-alert's tracking field against the customer's packages. */
export function parcelsOut(field: string | null | undefined, packages: ParcelPackage[]): PrealertParcelsOut {
  const p = matchPrealertParcels(field, packages);
  const label = parcelStatusLabel(p);
  return {
    state: p.state,
    matched: p.matched,
    total: p.total,
    label,
    numbers: p.numbers.map((n) => ({ number: n.number, received: !!n.match, ref: n.match?.ref ?? null, description: n.match?.description || null })),
    hint: p.state === "received" ? null : PARCEL_WAITING_HINT,
  };
}

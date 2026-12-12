/**
 * What a CUSTOMER sees as a package's status — THE one rule. PURE (no I/O).
 *
 * THIS FILE IS CODE-IDENTICAL IN THREE REPOS: SwiftboxAdmin
 * `lib/customer-facing-status-core.ts`, SwiftboxApp
 * `src/lib/customer-facing-status-core.ts` and the website's
 * `src/lib/customer-facing-status-core.ts`. Change all three together. It
 * imports only the two other code-identical cores.
 *
 * Every customer surface goes through `customerFacingView`: the customer app
 * (package list, package page), the public tracker (/api/track), the WhatsApp
 * bot's lookup (/api/agent/packages) — and the admin's "Customer sees" column,
 * so the office sees exactly what the customer sees. Each surface only gathers
 * the facts (raw ship_status, clearance, the office's override, Consolidated
 * Billing membership, the Airdrop receive time) and asks this.
 *
 * NO PLACE FOR A CONSOLIDATED PACKAGE (Brent, 2026-10-29, Koren Small SBX-1006 —
 * the bot told her every package was "In Transit to Piarco"; supersedes the 23 Oct
 * "Received in Miami" step). A customer is NEVER told where a consolidated package
 * is: no Miami, Trinidad, Piarco, warehouse or airport in any status a customer
 * sees. Until the group's last package is in (the group is still collecting:
 * before Send now / opt-out / a release) every member reads "Consolidated".
 * After that every member shows ONE status, the group's (the status of its
 * LEAST-ADVANCED package still on its way, never backwards — Brent, 23 Oct, restated
 * 5 Dec 2026) in location-free words: Consolidated, In Transit, Awaiting
 * Clearance, Cleared – Ready to Deliver, Out for Delivery, Delivered
 * (CB_GROUP_STEP_LABELS). Every answer with `cb` — and every answer for a
 * customer whose Consolidated Billing switch is on (`consolidatedCustomer`) —
 * passes through cbLocationFreeLabel last, so no branch can leak a place.
 *
 * ORDER
 *  G. CONSOLIDATED BILLING GROUP STATUS (Brent, 2026-10-23) — first, for an
 *     ACTIVE member whose own package is not Out for Delivery / Delivered, when
 *     the surface read the group facts (CB_MEMBERSHIP_SELECT does):
 *       - group still collecting (an OPEN group: before Send now / opt-out /
 *         a release): "Consolidating" for EVERY member from the moment it joins,
 *         wherever it physically is — In Miami, shipped, in the air, landed,
 *         clearing, cleared, held (Brent, 2026-10-26, Koren Small SWIFT-1006:
 *         replaces the 23 Oct R1 "Received in Miami" step, which made members
 *         still in Miami read as if nothing was being consolidated). The 5 pm
 *         drop never applies to them;
 *       - group released (closed): EVERY member shows the real status of the
 *         group's LEAST-ADVANCED member (cbGroupLeastSql; removed, cancelled and
 *         delivered members do not count), never below the group's own floor
 *         (cbGroupFloorSql) — the group moves through the stages together and
 *         never backwards. A member's own floor is NOT an input: one shown ahead
 *         steps back once (see the note above CustomerFacingInput). `group` on
 *         the answer; `cb` stays true, so no shipment number, date or customs
 *         detail shows.
 *     A status the office set on the package (a notice, or a current stage label)
 *     still shows on top. Without group
 *     facts (groupReleased undefined) the older steps below apply unchanged.
 *  0. AN ISSUED INVOICE (Brent, 2026-10-18/19): a package on an issued invoice
 *     is in Trinidad and ready to dispatch, so until it is out for delivery
 *     the customer sees "Cleared – Ready to Deliver" — nothing earlier, ever.
 *     It beats Consolidated Billing's masking, the 5 pm drop and the real
 *     stage. Of the office's statuses only these still show: a stage label
 *     LATER than it (Out for Delivery / Delivered), and a notice (Delayed / On
 *     hold) set AT OR AFTER the invoice was issued — one set before is stale
 *     (`isPreIssueOverride`; the admin deletes those on issue). Out for
 *     Delivery (raw 4) and Delivered (raw 5) are shown as normal.
 *  1. A status the office set (customer-status-core.ts). A notice ("Delayed",
 *     "On hold — contact us") always wins. A stage label wins too, except on a
 *     package HELD by Consolidated Billing, which only ever gets a notice.
 *  2. CONSOLIDATED BILLING (Brent, 2026-10-13). An ACTIVE member of a group
 *     (not removed from it, never Buy For Me), read WITHOUT group facts:
 *       - group still collecting (open / closed, not sent)           → Consolidating
 *       - released, not yet left Miami (no shipment line, 5 pm drop
 *         not passed)                                              → Received in Miami
 *       - out for delivery / delivered (raw 4 / 5)                  → those
 *       - NOT held (released and its bill issued, released with nothing to
 *         bill, or left off the bill), at 3 and cleared             → Ready for delivery
 *       - everything else: manifested, the 5 pm drop, in the air, landed,
 *         clearing, cleared but still held, waiting for the rest of the
 *         group                                                    → Consolidating
 *     A member uses its own steps (`CB_STEP_LABELS`) and NEVER shows a
 *     shipment number, a transit or clearance date, an ETA, customs figures
 *     or a per-package invoice before the group's bill: `cb` on the answer
 *     tells the surface to hide them. Where it is and when it ships or lands
 *     is internal only (R13 / R13a).
 *  3. The 5 pm "In Transit to Piarco" drop (auto-transit-core.ts) — never for
 *     a Consolidated Billing member. Since 2026-10-26 it applies whether or not
 *     the package is on a shipment / Airdrop manifest yet (Brent: the 22 Oct
 *     "never In Transit while unmanifested" gate is removed for ordinary
 *     packages); the floor keeps it from ever going back to In Miami.
 *  4. The real stage, in the customer's words.
 *
 * NEVER BACKWARDS (Brent, 2026-10-20). `displayFloor` is the highest status the
 * customer has already been shown (SwiftboxAdmin swiftbox_package_display_status,
 * migration 083, written only through the admin's one guarded writer). Every
 * step above shows AT LEAST that: a package the 5 pm drop already showed In
 * Transit does not fall back to In Miami when its shipment is linked to an
 * Airdrop manifest, and a Consolidated Billing member that already read
 * "Consolidating" does not fall back to In Miami. The floor is a ladder rank
 * (package-status-core.ts in the admin): 0 In Miami, 1 In Transit, 2 Awaiting
 * Clearance, 3 Cleared (shown as Awaiting Clearance), 4 Ready to Deliver. It
 * never reaches Out for Delivery / Delivered — those come from the real stage.
 * Absent / null = no floor (the table may not exist yet): exactly the old rule.
 *
 * PRE-ALERTS (Brent, 2026-12-12; replaced R4 of 2026-10-23). A pre-alert only ever
 * reads "Received" or "Waiting to match" (+ PREALERT_WAITING_HINT) — never a count of
 * packages, a place, transit, customs or invoice state, for any customer.
 *
 * CLEARANCE SCHEDULED / CLEARED – AWAITING INVOICE (Brent, 2026-11-24). Two steps
 * between Awaiting Clearance and Cleared – Ready to Deliver, both on step 2:
 *   - "Clearance Scheduled – Wed 25 Nov": the shipment has a customs appointment
 *     (clearanceFactsSql) and its line is at raw 3 (landed). A date recorded before
 *     landing is stored and shows once it lands. Never for a Consolidated Billing
 *     member or a CB customer (the clearing stage is not shown to them).
 *   - "Customs cleared – invoice processing" (until 2026-12-11 "Cleared – Awaiting
 *     Invoice"): raw 3 on a shipment marked cleared, the package on no issued invoice
 *     yet (an issued invoice still reads Cleared – Ready to Deliver). Out for Delivery
 *     (raw 4) is only written once the invoice is issued, so this also covers a package
 *     already on a van whose invoice is still a draft.
 *     Floor rank 3. A released CB group reads it too (CB_GROUP_CODE.CLEARED).
 *   A package bonded or seized on its customs line keeps its own status (neither).
 *
 * SHIPMENT DELAYS (Brent, 2026-11-26; see shipmentDelaySql / applyDelay). An overlay on
 * one step, never a status: "Delayed by airline – tentatively scheduled for Fri 27 Nov"
 * on In Transit; "Delayed – awaiting remaining cargo from the airline" on the landed
 * awaiting-customs step. When a delay ends the customer is on Awaiting Clearance (or
 * Clearance Scheduled – <day>). Never for an open Consolidated Billing group.
 *
 * DISPLAY ONLY. Nothing here is written anywhere; the real status, customs,
 * invoices, delivery and the admin's own chips never read it.
 */
import { CUSTOMER_STAGE_LABELS, cleanNote, customerNoticeStage, customerStageOf, isSystemCustomerStatus, customerStatusStage, customerStatusView, isCustomerStatusKey, isOverrideActive, type CustomerStage, type StoredOverride } from "./customer-status-core";
import { inTransitLabel, isAutoTransitDue } from "./auto-transit-core";

/** Every member of a group still collecting (Brent, 2026-10-29: "Consolidated"). */
export const CB_CONSOLIDATING_LABEL = "Consolidated";
export const CB_READY_LABEL = "Ready for delivery";
/**
 * Kept for old imports: since 2026-10-29 a member that has not left yet reads
 * "Consolidated" like every other member — never a place.
 */
export const CB_RECEIVED_MIAMI_LABEL = CB_CONSOLIDATING_LABEL;
/** The first step of a member's stepper (location-free). */
export const CB_RECEIVED_LABEL = "Received";

const CB_PLACE = String.raw`(?:the\s+)?(?:miami(?:\s+warehouse)?|trinidad(?:\s+(?:and|&)\s+tobago)?|tobago|piarco|port\s+of\s+spain|(?:our\s+)?warehouse|airport)`;

/**
 * A consolidated package's status with every place taken out (Brent, 2026-10-29).
 * "In Transit to Piarco" → "In Transit"; "In Miami" / "Received in Miami" →
 * "Consolidated"; "Arrived in Trinidad" → "Arrived"; any other "in / to / at
 * <place>" is cut. Labels with no place come back unchanged.
 */
export function cbLocationFreeLabel(label: string): string {
  const t = String(label ?? "").trim();
  if (new RegExp(String.raw`^(?:received\s+)?(?:in|at)\s+${CB_PLACE}$`, "i").test(t)) return CB_CONSOLIDATING_LABEL;
  const out = t
    .replace(new RegExp(String.raw`\s*\b(?:to|in|at|from|through|via)\s+${CB_PLACE}\b`, "gi"), "")
    .replace(new RegExp(String.raw`\b${CB_PLACE}\b\s*`, "gi"), "")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([,.;:)])/g, "$1")
    .replace(/(?:[\s,—–-]+|\s+\b(?:with|to|in|at|from|by)\b)+$/i, "")
    .trim();
  return out || CB_CONSOLIDATING_LABEL;
}

/**
 * A pre-alert's words (Brent, 2026-12-12, replaces R4's "Not yet received in Miami" /
 * "Flagged — checking with warehouse"): a pre-alert may only ever say "Received" or
 * "Waiting to match" — for EVERY customer, Consolidated Billing or not: never a place,
 * transit, customs or invoice state. Number by number, and "Received X of Y", come from
 * prealert-parcels-core.ts (PARCEL_* — the same two words). A flag on the office side
 * changes nothing the customer reads. The old constant names are kept for imports.
 */
export const PREALERT_NOT_RECEIVED_LABEL = "Waiting to match";
export const PREALERT_FLAGGED_LABEL = PREALERT_NOT_RECEIVED_LABEL;
export const PREALERT_NOT_RECEIVED_CB_LABEL = PREALERT_NOT_RECEIVED_LABEL;
export const PREALERT_FLAGGED_CB_LABEL = PREALERT_NOT_RECEIVED_LABEL;
/** Under "Waiting to match", wherever a pre-alert is shown to a customer. */
export const PREALERT_WAITING_HINT = "If your store shows this as delivered, it may already be with us — check My Packages.";

export type PrealertFacingStatus = { label: string; flagged: boolean };

/**
 * What the customer sees for a PRE-ALERT with no package matched yet: always
 * "Waiting to match". `flagged` = an active missing-check-in flag (the admin's
 * swiftbox_prealert_flags row with no cleared_at) — kept for staff, never worded.
 */
export function prealertFacingStatus(i: { flagged?: boolean | null; consolidated?: boolean | null }): PrealertFacingStatus {
  return { label: PREALERT_NOT_RECEIVED_LABEL, flagged: !!i.flagged };
}

/** What a customer sees once the package's invoice is issued (the admin's own chip wording). */
export const CLEARED_READY_LABEL = "Cleared – Ready to Deliver";

/**
 * The shipment is cleared; this package's invoice is not issued yet (Brent, 2026-11-24;
 * reworded 2026-12-11 — was "Cleared – Awaiting Invoice"). It lasts until the invoice is
 * ISSUED: a draft never counts, and Out for Delivery is only written once the invoice is
 * issued (admin lib/delivery.ts markPackagesOutForDelivery), so a package on a van with a
 * draft still reads this.
 */
export const CLEARED_AWAITING_INVOICE_LABEL = "Customs cleared – invoice processing";
/** What the label means, in words a person or the bot can repeat as they are. Never "on the van", never "nothing is due". */
export const INVOICE_PROCESSING_MEANING = "Your package has cleared customs and your invoice is being prepared. You'll see the cost in the app shortly.";
/** The shipment's customs appointment is booked; the label carries its date. */
export const CLEARANCE_SCHEDULED_LABEL = "Clearance Scheduled";

/**
 * The appointment lives in swiftbox_audit_log (entity 'shipment', entity_id = ship_no):
 * the NEWEST row among these two actions is the current state. A scheduled row's
 * to_value is the date (YYYY-MM-DD); a removed row means none. Written only by the admin.
 */
export const CLEARANCE_SCHEDULED_ACTION = "clearance_scheduled";
export const CLEARANCE_SCHEDULE_REMOVED_ACTION = "clearance_schedule_removed";

/** SQL: the current appointment date of shipment `shipNoExpr` (YYYY-MM-DD), NULL for none. */
export function clearanceScheduledOnSql(shipNoExpr: string): string {
  return `(SELECT csa.to_value FROM swiftbox_audit_log csa WHERE csa.entity_type = 'shipment' AND csa.entity_id = ${shipNoExpr} AND csa.action IN ('${CLEARANCE_SCHEDULED_ACTION}', '${CLEARANCE_SCHEDULE_REMOVED_ACTION}') ORDER BY csa.id DESC LIMIT 1)`;
}

/** SQL: the customs line `shipIdExpr` (a mod_shipment.ship_id) is bonded or seized. */
export function customsHeldSql(shipIdExpr: string): string {
  return `EXISTS (SELECT 1 FROM customs_lines clh WHERE clh.ship_id = ${shipIdExpr} AND (clh.bond_flag = 1 OR clh.seize_flag = 1))`;
}

/**
 * SHIPMENT DELAYS (Brent, 2026-11-26; DELAY_STATUS_PLAN.md). A shipment-level overlay on
 * the real stage — never a status of its own:
 *   - airline_bumped: the flight was bumped while In Transit. Shown on step 1 only.
 *   - part_shipment: the airline short-landed the cargo. Shown on step 2 only, once
 *     landed (Awaiting Clearance / Clearance Scheduled), until all cargo arrives or the
 *     shipment is cleared.
 * The admin keeps the record in its own table (migration 121) and PUBLISHES the state as
 * swiftbox_audit_log rows (entity 'shipment', entity_id = ship_no): the NEWEST row among
 * these two actions is the current delay. A set row's to_value is "<kind>|<YYYY-MM-DD or
 * empty>"; an ended row means none. Every repo reads it with no migration.
 */
export const SHIPMENT_DELAY_SET_ACTION = "shipment_delay_set";
export const SHIPMENT_DELAY_ENDED_ACTION = "shipment_delay_ended";
export const DELAY_KINDS = ["airline_bumped", "part_shipment"] as const;
export type DelayKind = (typeof DELAY_KINDS)[number];
export type DelayFacts = { kind: DelayKind; date: string | null };

/** SQL: the shipment `shipNoExpr`'s published delay ("<kind>|<date>"), NULL for none. */
export function shipmentDelaySql(shipNoExpr: string): string {
  return `(SELECT CASE WHEN sda.action = '${SHIPMENT_DELAY_SET_ACTION}' THEN sda.to_value END FROM swiftbox_audit_log sda WHERE sda.entity_type = 'shipment' AND sda.entity_id = ${shipNoExpr} AND sda.action IN ('${SHIPMENT_DELAY_SET_ACTION}', '${SHIPMENT_DELAY_ENDED_ACTION}') ORDER BY sda.id DESC LIMIT 1)`;
}

/** "<kind>|<date>" → DelayFacts; anything else → null. */
export function delayFactsOf(v: unknown): DelayFacts | null {
  if (v == null) return null;
  const [k, d] = String(v).split("|");
  const key = String(k ?? "").trim();
  const kind = (DELAY_KINDS as readonly string[]).includes(key) ? (key as DelayKind) : null;
  return kind ? { kind, date: scheduledDateOf(d) } : null;
}

/** DelayFacts → the published to_value. */
export function delayStateValue(f: DelayFacts): string {
  return `${f.kind}|${scheduledDateOf(f.date) ?? ""}`;
}

export const DELAY_BUMPED_LABEL = "Delayed by airline";
export const DELAY_PART_LABEL = "Delayed – awaiting remaining cargo from the airline";

/** Today in Trinidad (UTC−4, no daylight saving), YYYY-MM-DD. */
export function trinidadDateOf(nowMs: number): string {
  return new Date(nowMs - 4 * 3600_000).toISOString().slice(0, 10);
}

/**
 * What a customer reads for a delay. A date only while it is today or later (Trinidad):
 * never a stale date. No flight numbers, AWB or piece counts — ever.
 */
export function delayLabel(f: DelayFacts, today: string): string {
  const date = scheduledDateOf(f.date);
  const day = date && date >= today ? scheduledDayLabel(date) : "";
  if (f.kind === "airline_bumped") {
    return day ? `${DELAY_BUMPED_LABEL} – tentatively scheduled for ${day}` : `${DELAY_BUMPED_LABEL} – new date to be confirmed`;
  }
  return day ? `${DELAY_PART_LABEL} – expected ${day}` : DELAY_PART_LABEL;
}

/**
 * SQL, ONE column for every surface: 'customs_hold' when the line is bonded / seized, else
 * "<appointment date or empty>#<published delay or empty>"; NULL with no shipment line.
 * Read with clearanceFactsOfRow. Columns of a mod_shipment row, e.g.
 * clearanceFactsSql("s.ship_no", "s.ship_id").
 */
export function clearanceFactsSql(shipNoExpr: string, shipIdExpr: string): string {
  return `(CASE WHEN ${shipIdExpr} IS NULL THEN NULL WHEN ${customsHeldSql(shipIdExpr)} THEN 'customs_hold' ELSE CONCAT(COALESCE(${clearanceScheduledOnSql(shipNoExpr)}, ''), '#', COALESCE(${shipmentDelaySql(shipNoExpr)}, '')) END)`;
}

export type ClearanceFacts = { scheduledOn: string | null; held: boolean; delay?: DelayFacts | null };

/** A YYYY-MM-DD that is a real calendar date, else null. */
export function scheduledDateOf(v: unknown): string | null {
  const t = v == null ? "" : String(v).trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) return null;
  const d = new Date(t + "T12:00:00Z");
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== t ? null : t;
}

/** A value read with clearanceFactsSql → CustomerFacingInput.clearance (null = nothing to say). */
export function clearanceFactsOfRow(v: unknown): ClearanceFacts | null {
  if (v == null || v === "") return null;
  if (String(v) === "customs_hold") return { scheduledOn: null, held: true };
  const t = String(v);
  const cut = t.indexOf("#");
  const d = scheduledDateOf(cut < 0 ? t : t.slice(0, cut));
  const delay = cut < 0 ? null : delayFactsOf(t.slice(cut + 1));
  if (!d && !delay) return null;
  return delay ? { scheduledOn: d, held: false, delay } : { scheduledOn: d, held: false };
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Wed 25 Nov" for 2026-11-25 (a calendar date, no time zone involved); "" for junk. */
export function scheduledDayLabel(date: string | null | undefined): string {
  const t = scheduledDateOf(date);
  if (!t) return "";
  const d = new Date(t + "T12:00:00Z");
  return WEEKDAYS[d.getUTCDay()] + " " + d.getUTCDate() + " " + MONTHS[d.getUTCMonth()];
}

/** "Clearance Scheduled – Wed 25 Nov" (plain "Clearance Scheduled" without a usable date). */
export function clearanceScheduledLabel(date: string | null | undefined): string {
  const day = scheduledDayLabel(date);
  return day ? CLEARANCE_SCHEDULED_LABEL + " – " + day : CLEARANCE_SCHEDULED_LABEL;
}

/**
 * CANCELLED (Brent, 2026-10-28): the office cancelled the package (picked up in
 * Miami, never shipped). TERMINAL — it beats everything, including the
 * never-backwards floor. Derived from swiftbox_audit_log: the package's NEWEST
 * row among PACKAGE_CANCEL_ACTION / PACKAGE_CANCEL_UNDO_ACTION (entity
 * 'package', entity_id = pk_id) is a cancel. The admin writes those rows
 * (lib/package-cancel.ts); every surface only reads them.
 */
export const CANCELLED_FACING_LABEL = "Cancelled";
export const PACKAGE_CANCEL_ACTION = "package_cancelled";
export const PACKAGE_CANCEL_UNDO_ACTION = "package_cancel_undo";

/** TRUE when the package whose id is the SQL expression `idExpr` is cancelled. Literals only. */
export function packageCancelledByIdSql(idExpr: string): string {
  return `EXISTS (SELECT 1 FROM swiftbox_audit_log pcx
            WHERE pcx.entity_type = 'package' AND pcx.entity_id = ${idExpr}
              AND pcx.action = '${PACKAGE_CANCEL_ACTION}'
              AND pcx.id = (SELECT MAX(pcy.id) FROM swiftbox_audit_log pcy
                             WHERE pcy.entity_type = 'package' AND pcy.entity_id = ${idExpr}
                               AND pcy.action IN ('${PACKAGE_CANCEL_ACTION}', '${PACKAGE_CANCEL_UNDO_ACTION}')))`;
}

/** Same test for a package id COLUMN such as "p.pk_id" (cast to the audit log's VARCHAR so idx_entity is used). */
export function packageCancelledColumnSql(pkColumn: string): string {
  if (!/^([a-z][a-z0-9_]*\.)?[a-z_]+$/i.test(pkColumn)) throw new Error("Invalid SQL column");
  return packageCancelledByIdSql(`CAST(${pkColumn} AS CHAR)`);
}

/**
 * SQL: the issued_at of the ISSUED invoice the package `pkExpr` is on, as
 * 'YYYY-MM-DD HH:MM:SS' on the database clock; '' when issued with no time
 * stamped; NULL when it is on no issued invoice. swiftbox_invoice_packages.pk_id
 * is UNIQUE, so there is at most one. Every surface reads the fact with this.
 */
export function invoiceIssuedAtSql(pkExpr: string): string {
  return `(SELECT COALESCE(DATE_FORMAT(i_cf.issued_at, '%Y-%m-%d %H:%i:%s'), '') FROM swiftbox_invoice_packages ip_cf JOIN swiftbox_invoices i_cf ON i_cf.invoice_id = ip_cf.invoice_id WHERE ip_cf.pk_id = ${pkExpr} AND i_cf.lifecycle = 'issued' LIMIT 1)`;
}

/** A value read with invoiceIssuedAtSql → CustomerFacingInput.invoiceIssuedAt (NULL stays null = not issued). */
export function invoiceIssuedAtFromRow(v: unknown): string | null {
  return v == null ? null : String(v);
}

/**
 * Is this office status stale once the package's invoice is issued — i.e.
 * EARLIER in the flow than Cleared – Ready to Deliver? A stage label up to
 * Awaiting Clearance always is; Out for Delivery / Delivered never are. A
 * notice is stale unless it was set at or after the issue (both times known,
 * same database clock). Unknown key → stale.
 */
export function isPreIssueOverride(o: StoredOverride, issuedAt: string | null | undefined): boolean {
  if (!isCustomerStatusKey(o.key)) return true;
  // A system notice ("Delivery attempted") only ever follows a delivery attempt,
  // which always comes after the issue — never stale, issue time known or not.
  if (isSystemCustomerStatus(o.key)) return false;
  const stage = customerStatusStage(o.key);
  if (stage != null) return stage <= 2;
  const set = o.setAt ? String(o.setAt) : "";
  const at = issuedAt ? String(issuedAt) : "";
  return !(set && at && set >= at);
}

/** A Consolidated Billing member's progress steps, 0–4 (the stepper / timeline). */
export const CB_STEP_LABELS: readonly string[] = [
  CB_RECEIVED_LABEL,
  CB_CONSOLIDATING_LABEL,
  CB_READY_LABEL,
  CUSTOMER_STAGE_LABELS[3],
  CUSTOMER_STAGE_LABELS[4],
];

/**
 * A released group's steps (`group` on the answer), location-free: step 2 reads
 * CLEARED_READY_LABEL when `ready`.
 */
export const CB_GROUP_STEP_LABELS: readonly string[] = [
  CB_CONSOLIDATING_LABEL,
  "In Transit",
  CUSTOMER_STAGE_LABELS[2],
  CUSTOMER_STAGE_LABELS[3],
  CUSTOMER_STAGE_LABELS[4],
];

/**
 * A package's ACTIVE Consolidated Billing membership (removed_at IS NULL, not a
 * Buy For Me package), as the admin's claim read gives it.
 */
export type CbMembership = {
  shippingReleased?: boolean;
  /** open | closed | released */
  state: string;
  /** The group's bill: null = not built yet, 0 = released with nothing to bill, >0 = the bill. */
  billId: number | null;
  /** That bill's lifecycle ('draft' | 'issued'); null when there is no bill. */
  billLifecycle: string | null;
  /** Set when this member was left off its group's bill (R11). */
  offBillReason: string | null;
  /** The group stopped collecting (Send now, opt-out, a release) — read with CB_GROUP_RELEASED_SQL. */
  groupReleased?: boolean;
  /** The group's code (CB_GROUP_CODE): its least-advanced counting member's, read with cbGroupLeastSql (old field name). */
  groupLast?: number | null;
  /** The group's never-backwards floor (ladder rank 0–4), read with cbGroupFloorSql. */
  groupFloor?: number | null;
  /** The published delay of the least-advanced member's shipment (cbGroupLeastDelaySql). */
  groupDelay?: DelayFacts | null;
  /** The group's id (staff screens only: "group #N status"; never shown to a customer). */
  groupId?: number | null;
};

/**
 * HELD from delivery: a member of an unreleased group (open / closed), or a
 * released member that goes out on its group's bill while that bill is not
 * issued yet. The admin's delivery pool and collections use this same
 * predicate (`isHeldFromDelivery` there delegates here). A member left off the
 * bill, or of a group with nothing to bill, flows on its own.
 */
export function isCbHeld(m: CbMembership | null | undefined): boolean {
  if (!m || m.shippingReleased) return false;
  if (m.state === "open" || m.state === "closed") return true;
  if (m.state !== "released" || m.offBillReason) return false;
  if (m.billId === 0) return false;
  return m.billId == null || m.billLifecycle !== "issued";
}

/**
 * GROUP STATUS (Brent, 2026-10-23; restated 2026-12-05). Once a group is CLOSED
 * (Send now, opt-out, any release) every member shows ONE status: the real status
 * of the group's LEAST-ADVANCED member still on its way, and they all move forward
 * together as that package moves. Removed / detached, archived, cancelled and
 * delivered members do not count. The group's shown status only ever moves
 * forward (its floor). (29 Oct – 5 Dec it followed the LAST package identified;
 * that let members show different statuses — group #214, SWIFT-1616.) Codes:
 */
export const CB_GROUP_CODE = { MIAMI: 0, TRANSIT: 1, CLEARANCE: 2, CLEARED: 3, READY: 4, OUT_FOR_DELIVERY: 5, DELIVERED: 6 } as const;

/**
 * SQL pieces over the group's members (alias suffix `a`): a member's code
 * (CB_GROUP_CODE) — no shipment line (or raw 0/1) = In Miami; raw 2 = In Transit;
 * on an ISSUED invoice = Ready; raw 3 on a shipment marked cleared = Cleared
 * (– Awaiting Invoice); raw 3 = Awaiting Clearance; raw 4 = Out for Delivery;
 * raw 5 = Delivered. A package's newest shipment line is the one that counts.
 */
function cbMemberCodeSql(a: string): string {
  return `CASE WHEN s_${a}.ship_id IS NULL THEN 0 WHEN s_${a}.ship_status >= 5 THEN 6 WHEN s_${a}.ship_status = 4 THEN 5
      WHEN EXISTS (SELECT 1 FROM swiftbox_invoice_packages ip_${a} JOIN swiftbox_invoices i_${a} ON i_${a}.invoice_id = ip_${a}.invoice_id WHERE ip_${a}.pk_id = m_${a}.pk_id AND i_${a}.lifecycle = 'issued') THEN 4
      WHEN s_${a}.ship_status = 3 AND EXISTS (SELECT 1 FROM swiftbox_shipment_clearance sc_${a} WHERE sc_${a}.ship_no = s_${a}.ship_no) THEN 3
      WHEN s_${a}.ship_status = 3 THEN 2 WHEN s_${a}.ship_status = 2 THEN 1 ELSE 0 END`;
}

/** The members that count toward the group's status: active, counted, not cancelled, not delivered. */
function cbCountingMembersSql(m: string, a: string): string {
  return `FROM swiftbox_cb_group_packages m_${a} JOIN mod_packages p_${a} ON p_${a}.pk_id = m_${a}.pk_id
    LEFT JOIN mod_shipment s_${a} ON s_${a}.ship_id = (SELECT MAX(s2_${a}.ship_id) FROM mod_shipment s2_${a} WHERE s2_${a}.package_id = m_${a}.pk_id)
   WHERE m_${a}.group_id = ${m}.group_id AND m_${a}.removed_at IS NULL AND NOT (p_${a}.archived_at IS NOT NULL AND s_${a}.ship_id IS NULL)
     AND (s_${a}.ship_id IS NULL OR s_${a}.ship_status < 5)
     AND NOT ${packageCancelledByIdSql(`CAST(m_${a}.pk_id AS CHAR)`)}`;
}

/**
 * SQL: the code (CB_GROUP_CODE) of the LEAST-ADVANCED member of the group of row
 * `m` that still counts (cbCountingMembersSql). NULL when none does (every member
 * delivered, removed or cancelled) — each member then shows its own status. A tie
 * goes to the latest Miami entry, then the higher pk_id (only the delay reads which).
 */
export function cbGroupLeastSql(m: string): string {
  return `(SELECT MIN(${cbMemberCodeSql("gl")}) ${cbCountingMembersSql(m, "gl")})`;
}

/**
 * SQL: the published shipment delay (shipmentDelaySql) of the newest shipment line of the
 * group's LEAST-ADVANCED member — the same member, in the same order, as cbGroupLeastSql.
 * NULL when that member is on no shipment or its shipment has no delay.
 */
export function cbGroupLeastDelaySql(m: string): string {
  return `(SELECT ${shipmentDelaySql("s_gd.ship_no")} ${cbCountingMembersSql(m, "gd")}
   ORDER BY ${cbMemberCodeSql("gd")} ASC, COALESCE(m_gd.entered_at, p_gd.date) DESC, m_gd.pk_id DESC LIMIT 1)`;
}

/** Old names (29 Oct – 5 Dec the group followed its last-identified member). Same SQL as the least-advanced one now. */
export const cbGroupLastSql = cbGroupLeastSql;
export const cbGroupLastDelaySql = cbGroupLeastDelaySql;

/**
 * The group's own never-backwards floor (a ladder rank 0–4, see the header): the
 * admin keeps it in DISPLAY_FLOOR_TABLE under pk_id = −group_id (a negative id is
 * never a package). NULL = nothing shown yet.
 */
export function cbGroupFloorSql(m: string): string {
  return `(SELECT f_gl.display_rank FROM swiftbox_package_display_status f_gl WHERE f_gl.pk_id = -${m}.group_id)`;
}

/** The group stopped collecting: Send now, opt-out, an office release, or released when the window closed. */
export const CB_GROUP_RELEASED_SQL = "(g.state = 'released' OR (g.close_reason IN ('customer','turned_off') AND g.state IN ('closed','released')))";

/** SQL for the membership facts of the member row `m` (swiftbox_cb_group_packages) — join `g` = groups, `b` = bills. */
export const CB_MEMBERSHIP_SELECT = `m.group_id AS cb_group_id, g.state AS cb_state, g.bill_id AS cb_bill_id, b.lifecycle AS cb_bill_lifecycle, m.off_bill_reason AS cb_off_bill_reason, (g.close_reason = 'customer' AND g.state IN ('closed','released')) AS cb_shipping_released, ${CB_GROUP_RELEASED_SQL} AS cb_group_released, ${cbGroupLeastSql("m")} AS cb_group_last, ${cbGroupFloorSql("m")} AS cb_group_floor, ${cbGroupLeastDelaySql("m")} AS cb_group_delay`;

/** A row read with CB_MEMBERSHIP_SELECT → CbMembership. */
export function cbMembershipFromRow(r: { cb_state: string | null; cb_bill_id: number | string | null; cb_bill_lifecycle: string | null; cb_off_bill_reason: string | null; cb_shipping_released?: number | string | null; cb_group_released?: number | string | null; cb_group_last?: number | string | null; cb_group_floor?: number | string | null; cb_group_delay?: string | null; cb_group_id?: number | string | null }): CbMembership | null {
  if (!r.cb_state) return null;
  return {
    state: String(r.cb_state),
    shippingReleased: !!Number(r.cb_shipping_released),
    billId: r.cb_bill_id == null ? null : Number(r.cb_bill_id),
    billLifecycle: r.cb_bill_lifecycle ?? null,
    offBillReason: r.cb_off_bill_reason ? String(r.cb_off_bill_reason) : null,
    groupReleased: !!Number(r.cb_group_released),
    groupLast: r.cb_group_last == null || r.cb_group_last === "" ? null : Number(r.cb_group_last),
    groupFloor: displayFloorOfRow(r.cb_group_floor),
    ...(delayFactsOf(r.cb_group_delay) ? { groupDelay: delayFactsOf(r.cb_group_delay) } : {}),
    ...(r.cb_group_id != null && r.cb_group_id !== "" ? { groupId: Number(r.cb_group_id) } : {}),
  };
}

/** A group's code (its least-advanced member's) → the ladder rank its members show (Out for Delivery / Delivered stay codes 5 / 6). */
export function cbGroupRankOfCode(code: number): number {
  return code >= CB_GROUP_CODE.OUT_FOR_DELIVERY ? code : code === CB_GROUP_CODE.READY ? 4 : Math.max(0, Math.min(3, code));
}

/**
 * The rank a released group shows: its least-advanced member's, never below the
 * group's floor — but the floor can only hold a group at a stage it really
 * reached BEFORE customs (In Transit / Awaiting Clearance). "Cleared – Ready to
 * Deliver" shows only while the least-advanced member really is Ready (on an
 * issued invoice); a stored Ready floor alone never shows it (2026-11-07: group
 * #62 read Cleared while every member was Awaiting Clearance).
 */
export function cbGroupShownRank(m: Pick<CbMembership, "groupLast" | "groupFloor">): number | null {
  if (m.groupLast == null || !Number.isFinite(m.groupLast)) return null;
  const rank = cbGroupRankOfCode(m.groupLast);
  return rank >= 4 ? rank : Math.max(rank, Math.min(m.groupFloor ?? 0, 2));
}

/*
 * ONE STATUS FOR EVERY MEMBER (Brent, 2026-12-05). A member of a closed group shows
 * the group's rank, NOT its own display floor: a member the customer was shown ahead
 * of the group (WR2218 / WR2343 In Transit while WR2560 was in Miami, group #214)
 * steps back to the group status ONE time, when this rule first applies to it. The
 * admin records that step in the package's Status history ("closed Consolidated
 * Billing group shows one status") and lowers its own floor to the group's; from then
 * on only the group's floor holds it, and that only moves forward. (4–5 Dec a member
 * kept its own floor until the group caught up — cbMemberShownRank, withdrawn.)
 */

export type CustomerFacingInput = {
  /** Raw mod_shipment.ship_status; null = no shipment line. The admin's derived Cleared (6) is accepted. */
  shipStatus: number | string | null | undefined;
  /** The package's shipment has a swiftbox_shipment_clearance row. */
  cleared?: boolean;
  /** mod_packages.pk_type: 1 AIR, 2 SEA. */
  pkType?: number | string | null;
  /** The office's stored override (any — this decides whether it is current). */
  override?: StoredOverride | null;
  /** Active Consolidated Billing membership; null / absent = not a member. */
  cb?: CbMembership | null;
  /** Airdrop receive time + mode, for the 5 pm drop. */
  airdrop?: { receivedAt: string | null; mode: string | null } | null;
  /**
   * The package's ISSUED invoice, read with invoiceIssuedAtSql: its issued_at
   * ('' = issued, time unknown); null / absent = on no issued invoice.
   */
  invoiceIssuedAt?: string | null;
  /**
   * The highest ladder rank already shown to the customer (0–4, see the header);
   * null / absent = none. Read with displayFloorOfRow.
   */
  displayFloor?: number | null;
  /** The office cancelled the package (packageCancelledColumnSql). Terminal. */
  cancelled?: boolean;
  /**
   * The shipment's customs appointment and whether this line is bonded / seized, read
   * with clearanceFactsSql / clearanceFactsOfRow. Absent = no appointment, not held.
   */
  clearance?: ClearanceFacts | null;
  /**
   * The customer's Consolidated Billing switch is on (users.consolidated_billing):
   * the answer's label is made location-free even for a package outside a group.
   */
  consolidatedCustomer?: boolean;
  nowMs?: number;
};

/** The admin's customer-facing floor table (migration 083). Read only here. */
export const DISPLAY_FLOOR_TABLE = "swiftbox_package_display_status";

/** A display_rank read from DISPLAY_FLOOR_TABLE → CustomerFacingInput.displayFloor (junk → null). */
export function displayFloorOfRow(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 ? Math.min(n, 4) : null;
}

export type CustomerFacingView = {
  /** Position on the progress bar, 0–4: CUSTOMER_STAGE_LABELS, or CB_STEP_LABELS when `cb`. */
  stage: CustomerStage;
  label: string;
  /**
   * office = set by the office; consolidated = Consolidated Billing; auto = the
   * 5 pm drop; floor = already shown earlier (never goes backwards); real = the
   * real stage.
   */
  source: "office" | "consolidated" | "auto" | "floor" | "real";
  /** The label is an office notice (Delayed / On hold): show it highlighted, the bar stays at `stage`. */
  notice: boolean;
  /** The office's note under its status, if any. */
  note: string | null;
  /** A Consolidated Billing member: CB steps; never a shipment number, transit / clearance date, ETA or customs detail. */
  cb: boolean;
  /** The Consolidating step: nothing after Miami may show, not even a date. */
  consolidating: boolean;
  /**
   * On an issued invoice and not yet out for delivery: Cleared – Ready to
   * Deliver, on step 2. A stepper names that step CLEARED_READY_LABEL.
   */
  ready: boolean;
  /**
   * A released Consolidated Billing member showing its GROUP's status (the
   * least-advanced member's): location-free steps (CB_GROUP_STEP_LABELS), still
   * with no shipment number, date or customs detail (`cb` stays true).
   */
  group?: boolean;
  /** The office cancelled the package: show CANCELLED_FACING_LABEL and no progress bar. */
  cancelled?: boolean;
  /** Customs cleared – invoice processing (step 2): a stepper names that step with `label`. */
  awaitingInvoice?: boolean;
  /** Clearance Scheduled (step 2): the appointment date, YYYY-MM-DD. */
  scheduledOn?: string | null;
  /**
   * A shipment delay relabels this step (Brent, 2026-11-26): the label says it, the bar
   * stays at `stage` and the rank is the stage's own. A stepper names the step `label`.
   */
  delayed?: DelayKind;
};

/** The group is still collecting (open, or closed by its window but not sent / released). */
export function cbGroupCollecting(m: CbMembership): boolean {
  if (m.groupReleased !== undefined) return !m.groupReleased;
  return (m.state === "open" || m.state === "closed") && !m.shippingReleased;
}

/**
 * A CB member's step from its real facts (readers without group facts). A
 * member of a group still collecting is always Consolidating (2026-10-26).
 * Otherwise step 0 = not yet left Miami (no shipment line, or a line still at
 * raw 0 / 1) and the 5 pm drop not passed.
 */
function cbStep(m: CbMembership, s: number | null, cleared: boolean, auto: boolean): CustomerStage {
  if (s === 5) return 4;
  if (s === 4) return 3;
  if (cbGroupCollecting(m)) return 1;
  if ((s == null || s <= 1) && !auto) return 0;
  if (!isCbHeld(m) && s === 3 && cleared) return 2;
  return 1;
}

/** A stage label the office set, placed on a CB member's steps (In Transit / Awaiting Clearance sit on step 1). */
function cbStepOfStage(stage: CustomerStage): CustomerStage {
  return stage === 0 ? 0 : stage <= 2 ? 1 : stage;
}

/**
 * A notice's progress-bar step: the step underneath, raised to the notice's own
 * step when it has one ("Delivery attempted" stays on Out for Delivery — the
 * customer saw that step, and the bar never goes backwards; Brent, 2026-11-19).
 */
function noticeBar(stage: CustomerStage, key: string): CustomerStage {
  const own = customerNoticeStage(key);
  return own != null && own > stage ? own : stage;
}

export function customerFacingView(i: CustomerFacingInput): CustomerFacingView {
  const v = applyDelay(facingView(i), i);
  // Last, for every branch: a consolidated package's status never names a place.
  return v.cb || (i.consolidatedCustomer && !v.cancelled) ? { ...v, label: cbLocationFreeLabel(v.label) } : v;
}

/**
 * SHIPMENT DELAY OVERLAY (Brent, 2026-11-26): relabels a view, never moves it. Only the
 * step the delay belongs to: airline bumped on In Transit (step 1), part shipment on the
 * awaiting-customs step (step 2, landed: Awaiting Clearance or Clearance Scheduled). Never
 * on: cancelled, an office status, Ready / Awaiting Invoice, a bonded / seized line, an
 * open Consolidated Billing group, a CB member read without group facts. A released
 * group uses its least-advanced member's shipment. When the delay ends the same view
 * comes back without it — Awaiting Clearance (or Clearance Scheduled – <day>).
 */
function applyDelay(v: CustomerFacingView, i: CustomerFacingInput): CustomerFacingView {
  if (v.cancelled || v.notice || v.ready || v.awaitingInvoice || v.consolidating || v.source === "office") return v;
  let d: DelayFacts | null;
  if (v.cb) {
    if (!v.group) return v;
    d = i.cb?.groupDelay ?? null;
  } else {
    if (i.clearance?.held) return v;
    d = i.clearance?.delay ?? null;
  }
  if (!d) return v;
  const today = trinidadDateOf(i.nowMs ?? Date.now());
  if (d.kind === "airline_bumped" && v.stage === 1) return { ...v, label: delayLabel(d, today), delayed: d.kind };
  if (d.kind === "part_shipment" && v.stage === 2) {
    const raw = i.shipStatus == null || i.shipStatus === "" ? null : Number(i.shipStatus);
    if (!v.cb && raw !== 3) return v;
    return { ...v, label: delayLabel(d, today), delayed: d.kind };
  }
  return v;
}

function facingView(i: CustomerFacingInput): CustomerFacingView {
  // C. Cancelled by the office: terminal, before everything (no floor, no CB mask).
  if (i.cancelled) {
    return { stage: 0, label: CANCELLED_FACING_LABEL, source: "office", notice: false, note: null, cb: false, consolidating: false, ready: false, cancelled: true };
  }
  const floor = displayFloorOfRow(i.displayFloor) ?? 0;
  // The floor as a customer stage: In Miami 0, In Transit 1, Awaiting Clearance /
  // Cleared / Ready 2 (Ready = the issued-invoice step).
  const floorStage: CustomerStage = floor >= 2 ? 2 : (floor as CustomerStage);
  const raw = i.shipStatus == null || i.shipStatus === "" ? null : Number(i.shipStatus);
  const s = raw === 6 ? 3 : raw != null && Number.isInteger(raw) ? raw : null;
  const cleared = raw === 6 || (s === 3 && !!i.cleared);
  const real = customerStageOf(s);
  const auto = i.airdrop ? isAutoTransitDue(i.airdrop.receivedAt, i.airdrop.mode, i.nowMs ?? Date.now()) : false;
  const cb = i.cb ?? null;
  const cbRaw = cb ? cbStep(cb, s, cleared, auto) : null;
  // A member already shown "Consolidating" never falls back to In Miami.
  const step: CustomerStage | null = cbRaw === 0 && floorStage >= 1 ? 1 : cbRaw;
  const word = (stage: CustomerStage) => (cb ? CB_GROUP_STEP_LABELS[stage] : stage === 1 ? inTransitLabel(i.pkType ?? 1) : CUSTOMER_STAGE_LABELS[stage]);

  // CB. Consolidated Billing group status (Brent, 2026-10-23) — before everything
  //     but the package's own Out for Delivery / Delivered.
  if (cb && cb.groupReleased !== undefined && s !== 4 && s !== 5) {
    const notice = (stage: CustomerStage, extra: Partial<CustomerFacingView>) => {
      const o = customerStatusView(i.override, real, true, false);
      return o?.kind === "notice"
        ? ({ cb: true, consolidating: false, ready: false, ...extra, stage: noticeBar(stage, o.key), label: o.label, source: "office", notice: true, note: o.note } as CustomerFacingView)
        : null;
    };
    if (!cb.groupReleased) {
      // Until Send now / opt-out: "Consolidated" for every member, wherever it
      // is (2026-10-26 / 2026-10-29). No location, no 5 pm drop.
      const consolidating = { cb: true, consolidating: true, ready: false, group: false };
      return notice(1, consolidating) ?? { ...consolidating, stage: 1, label: CB_CONSOLIDATING_LABEL, source: "consolidated", notice: false, note: null };
    }
    // ONE status for the closed group: the least-advanced member's, never below the
    // GROUP's floor. The member's own floor is not an input (2026-12-05).
    const rank = cbGroupShownRank(cb);
    if (rank != null) {
      // A status the office set on THIS package still wins (a notice, or a stage
      // label while it is current) — Brent, 2026-12-05.
      const office = customerStatusView(i.override, real, false, false);
      if (office?.kind === "stage") {
        return { cb: true, consolidating: false, ready: false, group: true, stage: office.stage, label: word(office.stage), source: "office", notice: false, note: office.note };
      }
      // After Send now: the least-advanced member's real status, never backwards.
      const stage: CustomerStage = rank >= 6 ? 4 : rank === 5 ? 3 : rank >= 2 ? 2 : (rank as CustomerStage);
      const ready = rank === 4;
      const awaitingInvoice = rank === 3;
      const extra = { cb: true, consolidating: false, ready, group: true, ...(awaitingInvoice ? { awaitingInvoice } : {}) };
      return notice(stage, extra) ?? { ...extra, stage, label: ready ? CLEARED_READY_LABEL : awaitingInvoice ? CLEARED_AWAITING_INVOICE_LABEL : word(stage), source: "consolidated", notice: false, note: null };
    }
  }

  // 0. An issued invoice (or a customer already shown Ready to Deliver):
  //    Cleared – Ready to Deliver until out for delivery.
  if ((i.invoiceIssuedAt != null || floor >= 4) && s !== 4 && s !== 5) {
    const ready = { cb: !!cb, consolidating: false, ready: true };
    const issuedAt = i.invoiceIssuedAt ?? "";
    const o = i.override && !isPreIssueOverride(i.override, issuedAt) ? i.override : null;
    const later = o ? customerStatusStage(o.key) : null;
    if (o && later != null && later > 2) {
      return { ...ready, ready: false, stage: later, label: word(later), source: "office", notice: false, note: cleanNote(o.note) };
    }
    if (o && later == null && isOverrideActive(o, 2)) {
      return { ...ready, stage: noticeBar(2, o.key), label: customerStatusView(o, 2, false)?.label ?? CLEARED_READY_LABEL, source: "office", notice: true, note: cleanNote(o.note) };
    }
    return { ...ready, stage: 2, label: CLEARED_READY_LABEL, source: i.invoiceIssuedAt != null ? "real" : "floor", notice: false, note: null };
  }

  const base = { cb: !!cb, consolidating: step === 1, ready: false };

  const office = customerStatusView(i.override, real, isCbHeld(cb), false);
  if (office?.kind === "notice") {
    return { ...base, stage: noticeBar(step ?? (Math.max(real, floorStage) as CustomerStage), office.key), label: office.label, source: "office", notice: true, note: office.note };
  }
  if (office?.kind === "stage" && (cb || office.stage > floorStage)) {
    return { ...base, consolidating: false, stage: cb ? cbStepOfStage(office.stage) : office.stage, label: word(office.stage), source: "office", notice: false, note: office.note };
  }
  if (cb && step != null) {
    const label = step === 0 ? CB_RECEIVED_MIAMI_LABEL : step === 1 ? CB_CONSOLIDATING_LABEL : step === 2 ? CB_READY_LABEL : CUSTOMER_STAGE_LABELS[step];
    return { ...base, stage: step, label, source: step <= 2 ? "consolidated" : "real", notice: false, note: null };
  }
  // Customs cleared – invoice processing / Clearance Scheduled (2026-11-24): never for a CB
  // member (handled above) and never for a bonded / seized line.
  if (!cb && !i.clearance?.held) {
    if ((s === 3 && cleared) || (floor === 3 && real <= 2)) {
      return { ...base, stage: 2, label: CLEARED_AWAITING_INVOICE_LABEL, source: s === 3 && cleared ? "real" : "floor", notice: false, note: null, awaitingInvoice: true };
    }
    const on = s === 3 && !i.consolidatedCustomer ? scheduledDateOf(i.clearance?.scheduledOn) : null;
    if (on) {
      return { ...base, stage: 2, label: clearanceScheduledLabel(on), source: "real", notice: false, note: null, scheduledOn: on };
    }
  }
  if (auto && real < 1 && floorStage <= 1) {
    return { ...base, stage: 1, label: word(1), source: "auto", notice: false, note: null };
  }
  if (floorStage > real) {
    return { ...base, stage: floorStage, label: word(floorStage), source: "floor", notice: false, note: null };
  }
  return { ...base, stage: real, label: word(real), source: "real", notice: false, note: null };
}

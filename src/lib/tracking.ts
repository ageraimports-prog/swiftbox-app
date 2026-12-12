/**
 * THE rule for "is this the same parcel?" between a customer's pre-alert and a
 * received package (Brent, 2026-11-04). PURE, no I/O.
 * CODE-IDENTICAL in SwiftboxApp src/lib/tracking.ts — change both together.
 *
 * WHY: the Miami warehouse / Airdrop stores a USPS parcel as the whole IMpb
 * barcode: "420" + the destination ZIP (5 digits) or ZIP+4 (9 digits) + the real
 * number. Customers pre-alert the real number. Exact-string matching never linked
 * the two (Shastri Maharaj #1167: 9339589677069924172208 vs WR1560
 * 420330159339589677069924172208), so the pre-alert stayed "Awaiting" and the
 * "please pre-alert" reminders kept going out.
 *
 * THE RULE, both halves, ALWAYS same customer (the caller scopes on user_id; a
 * match never crosses customers):
 *   1. Equal after clean-up (trackingKey): upper-case, no spaces or dashes, and an
 *      all-digit value starting 420 and longer than 22 loses "420"+ZIP or
 *      "420"+ZIP+4 — whichever leaves 20–22 digits starting with 9. The two can
 *      never both qualify: they differ by 4 digits and the window is 3 wide.
 *   2. Fallback: one value ends with the other and the shorter is 18+ characters.
 *      This is what links USPS's 26-digit 92… numbers, which rule 1 leaves whole.
 *   3. FedEx (Brent, 2026-11-06): the warehouse stores a FedEx parcel as its 34-digit
 *      barcode, 96…, whose LAST 12 DIGITS are the number the customer sees (Petal Sawh
 *      #1193: 879520152332 vs WR1632 9622080430005261840700879520152332). Exactly
 *      that shape only: a 12-digit tail of anything else is too short to trust.
 *
 * The link stays computed at read time, in JS by `trackingsMatch` and in SQL by
 * `trackingMatchSql`. The two MUST agree — scripts/verify-tracking-dev.ts runs both
 * over the same pairs on MySQL. (Since 2026-12-12 a RECORD of which number of a
 * pre-alert matched which package is kept in swiftbox_prealert_tracking, migration
 * 126 — written from this rule, never a second rule.)
 */

/** Below this a shared ending could be chance (a 12-digit FedEx number etc.). */
export const TRACKING_SUFFIX_MIN = 18;

/** The FedEx rule's two shapes: the 34-digit barcode and the customer's 12-digit number. */
const FEDEX_BARCODE = /^96\d{32}$/;
const FEDEX_NUMBER = /^\d{12}$/;
const FEDEX_NUMBER_LENGTH = 12;

/** Upper-case, every space and dash removed. Blank stays blank. */
export function normalizeTracking(raw: unknown): string {
  return String(raw ?? "").toUpperCase().replace(/[\s-]/g, "");
}

/** A normalised value without its IMpb 420+ZIP routing prefix, when it has one. */
export function stripImpbPrefix(norm: string): string {
  if (!/^420\d+$/.test(norm) || norm.length <= 22) return norm;
  for (const zipDigits of [5, 9]) {
    const rest = norm.slice(3 + zipDigits);
    if (/^9\d{19,21}$/.test(rest)) return rest;
  }
  return norm;
}

/** The key two values must share to be the same parcel under rule 1. */
export function trackingKey(raw: unknown): string {
  return stripImpbPrefix(normalizeTracking(raw));
}

/** Rule 3: one value is a FedEx barcode, the other the 12-digit number it ends with. */
function fedexBarcodeMatches(barcode: string, number: string): boolean {
  return FEDEX_BARCODE.test(barcode) && FEDEX_NUMBER.test(number) && barcode.endsWith(number);
}

/** The same parcel? Rule 1, the fallback or the FedEx rule. Blank never matches. */
export function trackingsMatch(a: unknown, b: unknown): boolean {
  const x = normalizeTracking(a);
  const y = normalizeTracking(b);
  if (!x || !y) return false;
  if (x === y || stripImpbPrefix(x) === stripImpbPrefix(y)) return true;
  if (fedexBarcodeMatches(x, y) || fedexBarcodeMatches(y, x)) return true;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.length >= TRACKING_SUFFIX_MIN && long.endsWith(short);
}

/**
 * What to look for when someone searches by a tracking number: the text as typed
 * is searched by the caller; these are the extra forms, so "9434-6501 …" and a
 * scanned barcode both find a package stored either way. Empty when the term is
 * not tracking-shaped (a name, a WR#).
 */
export function trackingSearchForms(term: unknown): string[] {
  const norm = normalizeTracking(term);
  if (!/^[A-Z0-9]{10,}$/.test(norm) || !/\d{6}/.test(norm)) return [];
  return [...new Set([norm, stripImpbPrefix(norm)])];
}

// ── Several numbers in one pre-alert field (Brent, 2026-12-12) ─────────────────
//
// WHY: customers type several tracking numbers into ONE pre-alert field (PA-894,
// Reena Bachan #1507: "TBA336974854179,TBA336945736316,TBA336984136012,
// TBA336959249419"). The whole string never equalled one package's tracking, so all
// four received packages left the pre-alert "Not yet received".
//
// `trackingNumbersIn` is THE split, used for what a pre-alert SHOWS (one line per
// number, "Received X of Y") and for the stored per-number record. Separators:
// commas, semicolons, slashes, pipes, tabs and new lines always; spaces too, EXCEPT
// inside a number typed with spaces ("9434 6081 0624 5712 3530 69" is one number):
// a piece is split on its spaces only when every piece with a digit is at least
// TRACKING_SPLIT_TOKEN_MIN long, otherwise its digit-carrying pieces are joined.
// Words with no digit ("and", "Tracking:") are dropped. A number has a digit and at
// least 5 characters. The same parcel written twice (trackingKey) is kept once.
//
// `prealertTrackingMatches` / `prealertTrackingMatchSql` answer "does this pre-alert
// field name this package?" for STATUS readers (matched / waiting, reminders, the
// lock rule). They keep the whole-field rule and add: any number in the field —
// split on every separator incl. spaces, OR with the spaces removed — matches under
// `trackingsMatch`. That candidate set always contains what `trackingNumbersIn`
// returns, so a number shown as matched is always matched in SQL too.
//
// VALUES are NOT split: a pre-alert's invoice value covers every parcel in its field,
// so the customer-paid gauge, Package Values and the declared-value seeds keep the
// whole-field link (`trackingMatchSql`) — split, US$108 would be counted on each of
// four packages.

/** Below this, space-separated pieces are read as ONE number typed with spaces. */
export const TRACKING_SPLIT_TOKEN_MIN = 8;
/** At most this many numbers are read from one field (SQL splits this far too). */
export const TRACKING_LIST_MAX = 20;
const NUMBER_MIN = 5;

/** Separators that always split (spaces are decided per piece). */
const LIST_SEPARATORS = /[,;/|\n\r\t]+/;

function cleanToken(t: string): string {
  return t.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** Every tracking number in a pre-alert's tracking field, in the order typed. */
export function trackingNumbersIn(raw: unknown): string[] {
  const out: string[] = [];
  const keys = new Set<string>();
  const add = (n: string) => {
    if (n.length < NUMBER_MIN || !/\d/.test(n) || out.length >= TRACKING_LIST_MAX) return;
    const k = trackingKey(n);
    if (keys.has(k)) return;
    keys.add(k);
    out.push(n);
  };
  for (const piece of String(raw ?? "").split(LIST_SEPARATORS)) {
    const tokens = piece.split(/\s+/).map(cleanToken).filter((t) => /\d/.test(t));
    if (!tokens.length) continue;
    if (tokens.length >= 2 && tokens.every((t) => t.length >= TRACKING_SPLIT_TOKEN_MIN)) tokens.forEach(add);
    else add(tokens.join(""));
  }
  return out;
}

/** Characters dropped before a field is split (match the SQL below). */
const STRIP_CHARS = ["#", ":", ".", '"', "'", "-"];

/** The two candidate lists the SQL builds: spaces as separators, and spaces removed. */
export function trackingCandidatesIn(raw: unknown): string[] {
  let s = String(raw ?? "").toUpperCase();
  for (const c of STRIP_CHARS) s = s.split(c).join("");
  const list = s.replace(/[;/|\n\r\t]/g, ",");
  const out = new Set<string>();
  for (const l of [list.replace(/ /g, ","), list.replace(/ /g, "")]) {
    for (const el of l.split(",").slice(0, TRACKING_LIST_MAX)) if (el.length >= NUMBER_MIN) out.add(el);
  }
  return [...out];
}

/** Does a pre-alert's tracking FIELD name this package's tracking? (status readers only) */
export function prealertTrackingMatches(field: unknown, packageTracking: unknown): boolean {
  if (trackingsMatch(field, packageTracking)) return true;
  if (!/[,;/|\s]/.test(String(field ?? ""))) return false;
  return trackingCandidatesIn(field).some((c) => trackingsMatch(c, packageTracking));
}

const SQL_OPERAND = /^(?:[a-z_][a-z0-9_]*(?:\.[a-z_][a-z0-9_]*)?|:[a-z_][a-z0-9_]*)$/i;

function operand(x: string): string {
  if (!SQL_OPERAND.test(x)) throw new Error("Invalid SQL operand");
  return x;
}

/**
 * Spaces and dashes gone; TRIM is implied. Always compared as utf8_general_ci (the
 * bridge's connection collation, case-insensitive): mod_packages is latin1, and a
 * function over a bound parameter against a latin1 column is MySQL's "Illegal mix
 * of collations".
 */
function cleanedSql(x: string): string {
  return `REPLACE(REPLACE(CONVERT(${x} USING utf8), ' ', ''), '-', '')`;
}

function keySql(n: string): string {
  return `CASE WHEN ${n} REGEXP '^420[0-9]{5}9[0-9]{19,21}$' THEN SUBSTRING(${n}, 9)
               WHEN ${n} REGEXP '^420[0-9]{9}9[0-9]{19,21}$' THEN SUBSTRING(${n}, 13)
               ELSE ${n} END`;
}

/**
 * `trackingsMatch` as a SQL condition between two columns (or a column and a
 * :named parameter). Blank never matches. The CALLER scopes it to one customer
 * (user_id = user_id); nothing here may be used across customers. A plain value
 * against a barcode is the suffix branch; then two barcodes of one parcel with
 * different ZIP forms; the last two are the FedEx rule, each way round. MySQL
 * 5.6-safe: no CTEs, one correlated row.
 */
export function trackingMatchSql(a: string, b: string): string {
  return matchExprSql(operand(a), operand(b));
}

/** trackingMatchSql over two SQL EXPRESSIONS — internal: callers outside this file pass columns. */
function matchExprSql(a: string, b: string): string {
  const A = cleanedSql(a);
  const B = cleanedSql(b);
  const m = TRACKING_SUFFIX_MIN;
  const fedex = (barcode: string, number: string) =>
    `(${barcode} REGEXP '^96[0-9]{32}$' AND ${number} REGEXP '^[0-9]{${FEDEX_NUMBER_LENGTH}}$' AND RIGHT(${barcode}, ${FEDEX_NUMBER_LENGTH}) = ${number})`;
  return `(LENGTH(${A}) > 0 AND LENGTH(${B}) > 0 AND (
         ${A} = ${B}
      OR (LENGTH(${A}) >= ${m} AND LENGTH(${B}) > LENGTH(${A}) AND RIGHT(${B}, LENGTH(${A})) = ${A})
      OR (LENGTH(${B}) >= ${m} AND LENGTH(${A}) > LENGTH(${B}) AND RIGHT(${A}, LENGTH(${B})) = ${B})
      OR (${A} LIKE '420%' AND ${B} LIKE '420%' AND (${keySql(A)}) = (${keySql(B)}))
      OR ${fedex(A, B)}
      OR ${fedex(B, A)}))`;
}

/** The field as a comma list, upper-cased, junk characters gone; spaces → `spaceAs`. */
function listSql(field: string, spaceAs: "," | ""): string {
  let x = `UPPER(CONVERT(${field} USING utf8))`;
  for (const c of [";", "/", "|"]) x = `REPLACE(${x}, '${c}', ',')`;
  for (const code of [10, 13, 9]) x = `REPLACE(${x}, CHAR(${code} USING utf8), ',')`;
  for (const c of STRIP_CHARS) x = `REPLACE(${x}, '${c === "'" ? "''" : c}', '')`;
  return `REPLACE(${x}, ' ', '${spaceAs}')`;
}

const NUMBERS_SQL = Array.from({ length: TRACKING_LIST_MAX }, (_, i) => `SELECT ${i + 1} AS n`).join(" UNION ALL ");

function anyElementSql(list: string, pkg: string): string {
  const el = `SUBSTRING_INDEX(SUBSTRING_INDEX(${list}, ',', ptn.n), ',', -1)`;
  return `EXISTS (SELECT 1 FROM (${NUMBERS_SQL}) ptn
                   WHERE ptn.n <= 1 + LENGTH(${list}) - LENGTH(REPLACE(${list}, ',', ''))
                     AND LENGTH(${el}) >= ${NUMBER_MIN}
                     AND ${matchExprSql(el, pkg)})`;
}

/**
 * `prealertTrackingMatches` as SQL: pre-alert FIELD column vs package tracking
 * column. STATUS readers only (never a value path — see above). The caller scopes
 * it to one customer, as for trackingMatchSql. MySQL 5.6-safe: the numbers table
 * is an uncorrelated derived table; the split runs only when the field holds a
 * separator, so a one-number field costs what it always did.
 */
export function prealertTrackingMatchSql(prealertField: string, packageTracking: string): string {
  const F = operand(prealertField);
  const P = operand(packageTracking);
  return `(${trackingMatchSql(F, P)}
      OR (${F} REGEXP '[,;/|[:space:]]'
          AND (${anyElementSql(listSql(F, ","), P)} OR ${anyElementSql(listSql(F, ""), P)})))`;
}

import "server-only";

/**
 * OPTIONAL DIRECT MYSQL TRANSPORT — see docs/mysql8-direct-transport.md.
 *
 * Selected by `src/lib/db.ts` ONLY when `process.env.MYSQL_URL` is set. When it is unset this
 * module is never imported-and-run (the dynamic `import("mysql2/promise")` below never executes),
 * so the bridge path carries zero extra cost and zero behaviour change.
 *
 * The bridge is PHP mysqli prepared statements + `fetch_assoc()` + `json_encode()`, WITHOUT
 * `MYSQLI_OPT_INT_AND_FLOAT_NATIVE` — every non-null column value comes back as a STRING. This
 * module reproduces that: every cell is a string or null, `affectedRows` counts CHANGED rows (not
 * matched rows — mysql2 enables `CLIENT_FOUND_ROWS` by default, mysqli does not), and `insertId`
 * is a plain number. See the file-level comment in `directTypeCast` for how.
 */

// ---- types (compile-time only; no runtime import of mysql2) --------------------------------
import type { Pool as Mysql2Pool, PoolOptions, ResultSetHeader, TypeCastField } from "mysql2/promise";

export type DirectResponse = {
  rows: Record<string, unknown>[];
  affectedRows: number;
  insertId: number;
};

/** The subset of mysql2's Pool this module actually uses — narrow on purpose, so a test can hand
 * in a lightweight fake without implementing the rest of mysql2's Pool API. */
export interface DirectPool {
  query(sql: string, values: unknown[]): Promise<[unknown, unknown]>;
  end(): Promise<void>;
}

type PoolFactory = (url: string) => Promise<DirectPool>;

// ---- cell + type-cast normalisation (pure — unit-testable with no connection at all) --------

/**
 * Turn a value mysql2 already decoded into the bridge's shape: a string, or null. Handles the
 * cases mysql2's own default decode can still hand back besides a string — a JS number (TINY /
 * SHORT / LONG / INT24 / YEAR, or a connection not using the big-number-string options below),
 * a boolean (mysql2 itself never produces one via the text-protocol parser, but this stays
 * defensive since nothing here may ever crash a request) and a Buffer (BLOB / BINARY / VARBINARY /
 * BIT — not a priority in this schema; "handle sensibly" per the brief, decoded as utf8 text, same
 * as any genuinely-text BLOB would come back from PHP's own byte string). DATE/DATETIME/TIMESTAMP
 * (via `dateStrings: true`) and DECIMAL/NEWDECIMAL (mysql2's own default, no `decimalNumbers`
 * option set) are already strings by the time this runs, so they pass straight through.
 */
export function normalizeDirectCell(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === "number" || typeof value === "bigint") return String(value);
  if (typeof value === "boolean") return value ? "1" : "0";
  if (typeof Buffer !== "undefined" && Buffer.isBuffer(value)) return value.toString("utf8");
  return value;
}

/**
 * Column types whose mysql2 DEFAULT decode is a JS number, not a string — TINY/SHORT/LONG/INT24/
 * YEAR always (small int types, no precision risk either way) and FLOAT/DOUBLE in particular
 * (`String(aFloat)` can round-trip to a different textual form than what the server actually sent,
 * e.g. scientific notation or trailing-zero differences). `LONGLONG` (BIGINT) is deliberately NOT
 * here: with `supportBigNumbers: true, bigNumberStrings: true` on the pool, mysql2's own default
 * decode already returns a string for it — reading the exact text the server sent, never a JS
 * number round-trip, which matters for values outside JS's safe-integer range.
 *
 * For these, `field.string()` reads the RAW length-coded text mysql2 already has in hand (the
 * TEXT protocol — used by `pool.query()`, not `pool.execute()` — transmits every value, numeric or
 * not, as ASCII text; `field.string()` and the default int/float decoders consume the exact same
 * byte span, confirmed by reading `mysql2/lib/packets/packet.js`: `readLengthCodedString`,
 * `parseLengthCodedIntNoBigCheck` and `parseLengthCodedFloat` all start by reading the same
 * length-prefix). So this is the SERVER'S OWN textual rendering, never a JS Number(...) round-trip.
 */
const NUMERIC_TEXT_TYPES = new Set(["TINY", "SHORT", "LONG", "INT24", "YEAR", "FLOAT", "DOUBLE"]);

/** Just the two members of mysql2's `TypeCastField` that `directTypeCast` reads — narrowed so a
 * test can build one without the rest of mysql2's (much larger) field-wrapper shape. A real
 * `TypeCastField` is assignable here, since this is a subset of it. */
export type DirectTypeCastField = Pick<TypeCastField, "type" | "string">;

/**
 * The pool's `typeCast`. JSON columns report charset BINARY even though they are utf8 text
 * underneath (mysql2's own documented caveat — see its text_parser.js console.warn), so they are
 * read with that encoding explicitly rather than through the BINARY-charset default.
 */
export function directTypeCast(field: DirectTypeCastField, next: () => unknown): unknown {
  if (NUMERIC_TEXT_TYPES.has(field.type)) return field.string();
  if (field.type === "JSON") return field.string("utf8");
  return normalizeDirectCell(next());
}

// ---- session setup (SET time_zone / sql_mode), run once per NEW pooled connection -----------

/**
 * `SET time_zone = '-04:00'` — Trinidad time, matching every PHP bridge connection (see
 * `src/lib/db-clock-core.ts` / BILLING_AUTOMATION_PLAN.md "C0"). `sql_mode` is left at the SERVER'S
 * OWN default unless `MYSQL_SESSION_SQL_MODE` is set explicitly: MySQL 8.4's shipped default sql_mode
 * includes `ONLY_FULL_GROUP_BY` and `STRICT_TRANS_TABLES`, which is STRICTER than the live MySQL
 * 5.6 host (`NO_ENGINE_SUBSTITUTION` only — see CLAUDE.md's ENUM invariant) and than the legacy PHP
 * admin's own connection (`sql_mode = ""`, explicitly non-strict). Silently forcing either default
 * here would be a real behaviour change (a strict session can refuse a write a non-strict one
 * accepts, e.g. the ENUM-garbage-becomes-'' case CLAUDE.md documents) — so this module does neither
 * by default and leaves the choice to whoever sets `MYSQL_URL` for a given MySQL 8 target.
 */
export function buildSessionSetupSql(env: Record<string, string | undefined> = process.env): string {
  const parts = ["time_zone = '-04:00'"];
  const mode = env.MYSQL_SESSION_SQL_MODE;
  if (mode !== undefined) parts.push(`sql_mode = ${mysqlStringLiteral(mode)}`);
  return `SET ${parts.join(", ")}`;
}

function mysqlStringLiteral(s: string): string {
  return `'${s.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
}

// ---- pool lifecycle --------------------------------------------------------------------------

/** Default pool size per warm serverless instance. Kept low: every warm Vercel lambda holds its
 * own pool against one shared Railway MySQL, so a large per-instance pool multiplies fast. */
export const DIRECT_POOL_DEFAULT_LIMIT = 3;
/** At most this many idle connections are kept per instance. */
export const DIRECT_POOL_MAX_IDLE = 1;
/** An idle connection is closed after this long (ms). Well below the server's
 * `wait_timeout` (90 s on Railway MySQL 8.4) so the client closes idle sockets cleanly before
 * the server drops them. */
export const DIRECT_POOL_IDLE_TIMEOUT_MS = 30_000;

function parsePoolLimit(raw: string | undefined): number | null {
  if (raw === undefined || raw.trim() === "") return null;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= 50 ? n : null;
}

/** How many pooled connections this instance may open at once — serverless-sane default,
 * env-overridable (`MYSQL_POOL_LIMIT`, or the older `MYSQL_URL_POOL_SIZE`). */
export function directConnectionLimit(env: Record<string, string | undefined> = process.env): number {
  return (
    parsePoolLimit(env.MYSQL_POOL_LIMIT) ??
    parsePoolLimit(env.MYSQL_URL_POOL_SIZE) ??
    DIRECT_POOL_DEFAULT_LIMIT
  );
}

/** Idle connections kept per instance: at most DIRECT_POOL_MAX_IDLE, and always fewer than the
 * pool limit — mysql2 only runs its idle-eviction timer when maxIdle < connectionLimit, so a
 * limit of 1 keeps no idle connection and is still closed after the idle timeout. */
export function directMaxIdle(connectionLimit: number): number {
  return Math.max(0, Math.min(DIRECT_POOL_MAX_IDLE, connectionLimit - 1));
}

async function createRealDirectPool(url: string): Promise<DirectPool> {
  // Loaded lazily and ONLY here: the bridge path never imports mysql2 at all.
  const mysql = await import("mysql2/promise");
  const options: PoolOptions = {
    uri: url,
    connectionLimit: directConnectionLimit(),
    maxIdle: directMaxIdle(directConnectionLimit()),
    idleTimeout: DIRECT_POOL_IDLE_TIMEOUT_MS,
    waitForConnections: true,
    queueLimit: 0,
    enableKeepAlive: true,
    keepAliveInitialDelay: 10_000,
    connectTimeout: 10_000,
    // Matches the bridge's `$mysqli->set_charset('utf8')` — the live 3-byte utf8, not utf8mb4
    // (mysql2's own default). See CLAUDE.md on the latin1/utf8 collation mix this must not disturb.
    charset: "utf8",
    // The server's own textual rendering for DATE/DATETIME/TIMESTAMP (never a JS Date).
    dateStrings: true,
    // BIGINT (LONGLONG) as an exact string, never a JS number that can lose precision above
    // Number.MAX_SAFE_INTEGER.
    supportBigNumbers: true,
    bigNumberStrings: true,
    // mysqli has no concept of a multi-statement batch here; the bridge runs exactly one
    // statement per call, and so does this pool.
    multipleStatements: false,
    // src/lib/db.ts already rewrites `:named` to positional `?` + a values array before this is
    // ever reached (toPositional) — never let mysql2 do its own named-placeholder rewriting too.
    namedPlaceholders: false,
    // mysql2 turns on CLIENT_FOUND_ROWS by default, so an UPDATE's affectedRows would count rows
    // MATCHED by the WHERE clause. mysqli does not set that flag, so its affected_rows counts rows
    // actually CHANGED. Removing the flag here is what makes the two agree (see the brief's item 2).
    flags: ["-FOUND_ROWS"],
    typeCast: directTypeCast,
  };
  const pool = mysql.createPool(options);
  const setupSql = buildSessionSetupSql();
  // Runs once per NEW physical connection, before anything else can be queued on it — mysql2
  // fires 'connection' synchronously inside getConnection(), before the connection is handed back
  // to whatever requested it, so `connection.query(setupSql, ...)` is guaranteed to be the first
  // command on the wire for that connection (mysql2's own documented pattern for session setup).
  //
  // mysql2/promise's own .d.ts claims this event hands back a PROMISE-flavoured PoolConnection
  // (no callback-style `.query`), but at RUNTIME the event is emitted deep inside the base
  // (callback-style) pool — `lib/base/pool.js`: `this.emit('connection', connection)` — before any
  // promise wrapping exists, so the object actually handed to the listener DOES take a callback.
  // The cast below is honest about that mismatch rather than fighting the (wrong, for this one
  // event) official types.
  const onConnection = pool.on.bind(pool) as unknown as (
    event: "connection",
    listener: (connection: { query(sql: string, cb: (err: Error | null) => void): void }) => void
  ) => void;
  onConnection("connection", (connection) => {
    connection.query(setupSql, (err) => {
      if (err) {
        // Never block or crash on this — a degraded session (wrong clock / sql_mode) is a
        // correctness problem to surface, not a reason to take the whole pool down.
        console.error("[mysql-direct] session setup failed", { message: err.message, code: (err as { code?: string }).code });
      }
    });
  });
  return pool as unknown as DirectPool;
}

type CachedPool = { url: string; pool: DirectPool };
const GLOBAL_POOL_KEY = "__swiftboxMysqlDirectPool__";

function globalSlot(): { cached?: CachedPool; creating?: Promise<DirectPool> } {
  const g = globalThis as unknown as Record<string, { cached?: CachedPool; creating?: Promise<DirectPool> } | undefined>;
  return (g[GLOBAL_POOL_KEY] ??= {});
}

/** Test-only seam: replace the real mysql2-backed factory with a fake. Passing `null` restores the
 * real one and drops whatever pool (real or fake) is currently cached. Never used outside
 * scripts/test-mysql8-direct.ts. */
export function __setDirectPoolFactoryForTests(factory: PoolFactory | null): void {
  const slot = globalSlot();
  slot.cached = undefined;
  slot.creating = undefined;
  poolFactoryOverride = factory;
}
let poolFactoryOverride: PoolFactory | null = null;

/**
 * The one pool for this process (cached on `globalThis` so Next.js dev HMR / module reloads reuse
 * it instead of leaking a new one on every reload). A URL change ends the old pool and starts a
 * new one — normal operation never changes `MYSQL_URL` mid-process; this exists so tests can prove
 * the cache keys on the URL rather than always returning the first pool ever made.
 */
export async function getDirectPool(url: string): Promise<DirectPool> {
  const slot = globalSlot();
  if (slot.cached && slot.cached.url === url) return slot.cached.pool;
  if (slot.creating) return slot.creating;
  const stale = slot.cached;
  const factory = poolFactoryOverride ?? createRealDirectPool;
  slot.creating = factory(url)
    .then((pool) => {
      slot.cached = { url, pool };
      slot.creating = undefined;
      if (stale) void stale.pool.end().catch(() => {});
      return pool;
    })
    .catch((e) => {
      slot.creating = undefined;
      throw e;
    });
  return slot.creating;
}

/** Run one statement over the direct pool. Mirrors the bridge's response shape exactly. */
export async function runDirect(url: string, sql: string, values: unknown[]): Promise<DirectResponse> {
  const pool = await getDirectPool(url);
  const [result] = await pool.query(sql, values);
  if (Array.isArray(result)) {
    return { rows: result as Record<string, unknown>[], affectedRows: 0, insertId: 0 };
  }
  const header = result as ResultSetHeader | undefined;
  return { rows: [], affectedRows: Number(header?.affectedRows ?? 0), insertId: Number(header?.insertId ?? 0) };
}

// ---- retry classification ---------------------------------------------------------------------

/**
 * The connection was NEVER established — no byte of the statement reached the server, so
 * re-sending a WRITE cannot double-apply it. Mirrors `isConnectFailure` in src/lib/db.ts for the
 * bridge's fetch-based transport. Deliberately NARROW: `ETIMEDOUT` is left out even though mysql2
 * labels its own connect-timeout with that exact code (`lib/base/connection.js`: `new
 * Error('connect ETIMEDOUT')`) — the same code can also appear on an already-open connection whose
 * socket hung later (an OS-level timeout, not mysql2's own), and an error object alone can't tell
 * the two apart. Erring on the side of "maybe sent" for a write is the same caution the bridge path
 * already applies to anything it cannot prove was never sent.
 */
export function isDirectConnectFailure(e: unknown): boolean {
  const code = String((e as { code?: unknown } | null)?.code ?? "");
  return ["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "EHOSTUNREACH", "ENETUNREACH"].includes(code);
}

/**
 * Broader set, READS only: every connect failure above, plus connection-level errors that can
 * happen on an already-open (and therefore maybe-already-used) connection — a lost connection
 * (`PROTOCOL_CONNECTION_LOST`), a reset (`ECONNRESET`), a hung socket (`ETIMEDOUT`) or a broken
 * pipe (`EPIPE`) — and a pool that had no connection to hand out before its own wait timed out
 * (`ER_GET_CONNECTION_TIMEOUT`), which is just as provably "never sent" as a connect failure but
 * is its own mysql2-specific code rather than a raw socket one.
 */
export function isDirectTransientReadError(e: unknown): boolean {
  if (isDirectConnectFailure(e)) return true;
  const code = String((e as { code?: unknown } | null)?.code ?? "");
  return ["PROTOCOL_CONNECTION_LOST", "ECONNRESET", "ETIMEDOUT", "EPIPE", "ER_GET_CONNECTION_TIMEOUT"].includes(code);
}

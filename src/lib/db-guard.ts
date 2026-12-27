/**
 * LOCAL = DEV DATABASE ONLY (Brent, 2026-10-13).
 *
 * Every byte of SQL this repo sends goes to a PHP bridge (lib/db.ts for the app,
 * scripts/bridge.ts for scripts). Production is `swiftbox_new_live_track` behind
 * https://livetracker.swiftboxtt.com/api-bridge/bridge.php. A local run — `next
 * dev`, a tsx script, a test — must reach the DEVELOPMENT database
 * (`swiftbox_dev`, behind /api-bridge-dev/bridge.php) and nothing else: on
 * 2026-10-12 a local dev server signed in with a test cookie wrote to live.
 *
 * TWO checks, both fail closed:
 *  1. The bridge URL (before any request): outside the production runtime it
 *     must be the dev bridge (a path segment `api-bridge-dev`), a loopback host,
 *     or an RFC 2606 `.invalid` host (the fake bridges the tests stub `fetch`
 *     with). Anything else — the production path, an alias, a typo — is refused.
 *  2. The database itself (first request of the process, lib/db.ts and
 *     scripts/bridge.ts): `SELECT DATABASE()` must not be a production name and
 *     must contain "dev" or "test".
 *
 * PRODUCTION RUNTIME = NODE_ENV "production" AND running on Vercel (VERCEL=1).
 * Requiring both means a local `next build`/`next start` or a script started
 * with NODE_ENV=production is still a local run. There is NO override: a
 * production write is done through the deployed admin, after Brent approves it
 * in chat, never from a developer machine (and no local file holds production
 * credentials any more).
 *
 * Pure (no imports) so next.config, the db module and the scripts share it.
 *
 * CODE-IDENTICAL IN THREE REPOS: SwiftboxAdmin lib/db-guard.ts, SwiftboxApp
 * src/lib/db-guard.ts and the website's src/lib/db-guard.ts. Change all three.
 */

export const PRODUCTION_DATABASES: readonly string[] = ["swiftbox_new_live_track", "swiftbox-live-track"];
export const PRODUCTION_BRIDGE_HOST = "livetracker.swiftboxtt.com";
export const DEV_BRIDGE_SEGMENT = "api-bridge-dev";

export function isProductionRuntime(env: Record<string, string | undefined> = process.env): boolean {
  return env.NODE_ENV === "production" && env.VERCEL === "1";
}

const HOW_TO_FIX =
  "Local runs must use the DEVELOPMENT database (swiftbox_dev): set BRIDGE_URL to " +
  `https://${PRODUCTION_BRIDGE_HOST}/${DEV_BRIDGE_SEGMENT}/bridge.php and the DEV key / secret ` +
  "in .env.local (CLAUDE.md, \"Local = dev database only\"). A change to PRODUCTION data needs Brent's explicit approval in chat " +
  "and is made through the deployed admin, never from a local machine.";

/** Why this bridge URL may not be used here, or null when it may. */
export function bridgeUrlProblem(url: string | undefined, env: Record<string, string | undefined> = process.env): string | null {
  if (isProductionRuntime(env)) return null;
  if (!url) return `BRIDGE_URL is not set. ${HOW_TO_FIX}`;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return `BRIDGE_URL is not a valid URL. ${HOW_TO_FIX}`;
  }
  const host = u.hostname.toLowerCase();
  if (host.endsWith(".invalid") || host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]") return null;
  if (u.pathname.split("/").includes(DEV_BRIDGE_SEGMENT)) return null;
  return (
    `Refusing to run: this is a local run (NODE_ENV=${env.NODE_ENV ?? "unset"}, not on Vercel) but BRIDGE_URL points at ` +
    `${host}${u.pathname}, which is not the development bridge — it may be PRODUCTION. ${HOW_TO_FIX}`
  );
}

/** Why this database may not be used here, or null when it may. */
export function databaseProblem(name: string | null | undefined, env: Record<string, string | undefined> = process.env): string | null {
  if (isProductionRuntime(env)) return null;
  const n = String(name ?? "").trim();
  if (PRODUCTION_DATABASES.includes(n)) {
    return `Refusing to run: this local run is connected to the PRODUCTION database (${n}). ${HOW_TO_FIX}`;
  }
  if (!/dev|test/i.test(n)) {
    return `Refusing to run: this local run is connected to database "${n || "(none)"}", which is not a dev/test database. ${HOW_TO_FIX}`;
  }
  return null;
}

/** Throw with the clear message — for startup (next.config.ts) and every bridge call. */
export function assertSafeBridgeUrl(url: string | undefined, env: Record<string, string | undefined> = process.env): void {
  const p = bridgeUrlProblem(url, env);
  if (p) throw new Error(p);
}

/**
 * OPTIONAL DIRECT MYSQL TRANSPORT (2026-12-27) — see docs/mysql8-direct-transport.md.
 *
 * `MYSQL_URL` (e.g. mysql://user:pass@host:3306/db) is the ONE sanctioned way to bypass the PHP
 * bridge and talk to MySQL directly with mysql2 (lib/mysql-direct.ts). It is entirely optional:
 * unset, `lib/db.ts` behaves exactly as before, through the bridge — nothing above this comment
 * changes. The SAME "local = dev database only" promise applies to it, in the SAME two layers as
 * the bridge: a static check of the connection string (mysqlUrlProblem, mirrors bridgeUrlProblem)
 * and a runtime check of the database it actually reached (mysqlDatabaseProblem, mirrors
 * databaseProblem) — with ONE deliberate escape hatch, `MYSQL_URL_ALLOW_STAGING=1`, for a staging
 * MySQL 8 host that is provably NOT the production host but may carry a copy of the production
 * schema (including its name) for a smoke test run separately from this session. The escape hatch
 * NEVER applies to the production host string itself, and a TEST OR VERIFICATION PROCESS
 * (lib/test-process.ts) may never use it to reach a database literally named
 * swiftbox_new_live_track / swiftbox-live-track, whatever flag is set. This file stays import-free,
 * so callers pass that fact in explicitly (`opts.isTestProcess`) rather than it being detected here.
 *
 * SIBLING REPOS (SwiftboxApp, the website) do not have a direct transport yet and do not need this
 * section — only this repo's `lib/db.ts` reads MYSQL_URL today. If one of them adds the same
 * feature, this section should be copied over too.
 */

export const MYSQL_URL_ALLOW_STAGING_ENV = "MYSQL_URL_ALLOW_STAGING";

const MYSQL_HOW_TO_FIX =
  "MYSQL_URL may only be used as the direct database transport for a loopback host, a database " +
  `named with "dev" or "test", or an explicit staging host: set ${MYSQL_URL_ALLOW_STAGING_ENV}=1 for ` +
  "a host that is provably not production. A change to PRODUCTION data needs Brent's explicit " +
  "approval in chat and is made through the deployed admin, never from a local machine.";

/** Hostname fragments that identify the production MySQL host, however MYSQL_URL spells it. */
const PRODUCTION_MYSQL_HOST_FRAGMENTS = [PRODUCTION_BRIDGE_HOST.toLowerCase(), "smarthost", "smartinfosys"];

function isProductionMysqlHost(host: string): boolean {
  const h = host.toLowerCase();
  return PRODUCTION_MYSQL_HOST_FRAGMENTS.some((f) => h.includes(f));
}

function isLoopbackOrFakeMysqlHost(host: string): boolean {
  const h = host.toLowerCase();
  return h === "localhost" || h === "127.0.0.1" || h === "::1" || h === "[::1]" || h.endsWith(".invalid");
}

/** The database name MYSQL_URL's own connection string names, or "" when it names none or the URL
 * cannot be parsed (never throws — `mysqlUrlProblem` is what refuses an unparsable URL). */
export function mysqlUrlDatabaseName(url: string): string {
  try {
    return decodeURIComponent(new URL(url).pathname.replace(/^\//, "")).split("?")[0];
  } catch {
    return "";
  }
}

/** Whether MYSQL_URL_ALLOW_STAGING=1 may be honoured for this host — never for the production
 * host itself, whatever the flag says. */
function mysqlStagingAllowed(host: string, env: Record<string, string | undefined>): boolean {
  return env[MYSQL_URL_ALLOW_STAGING_ENV] === "1" && !isProductionMysqlHost(host);
}

/**
 * Why `name`, reached over a host that is not the production host, may not be used — shared by the
 * static (connection-string) check and the runtime (`SELECT DATABASE()`) check below, so the two
 * layers always agree. `host` is used only to decide whether the staging flag applies.
 */
function mysqlDbNameProblem(
  name: string,
  host: string,
  env: Record<string, string | undefined>,
  opts: { isTestProcess?: boolean }
): string | null {
  const n = name.trim();
  const isKnownProductionName = PRODUCTION_DATABASES.includes(n);
  // Belt and braces, named explicitly: no flag and no runtime ever puts a test or verification
  // process on a database carrying the production name, even on a host that is clearly not
  // production (a staging box might be seeded from a production dump under its original name).
  if (opts.isTestProcess && isKnownProductionName) {
    return `a test or verification process may never use database "${n}", even with ${MYSQL_URL_ALLOW_STAGING_ENV}=1`;
  }
  if (mysqlStagingAllowed(host, env)) return null;
  if (isKnownProductionName) return `database "${n}" is the PRODUCTION database`;
  if (!/dev|test/i.test(n)) return `database "${n || "(none)"}" is not a dev/test database`;
  return null;
}

/**
 * Why MYSQL_URL may not be used as the direct database transport, or null when it may — checked
 * against the connection string itself, before anything connects. Mirrors `bridgeUrlProblem`:
 * production runtime bypasses it; a loopback (or `.invalid` test-fixture) host bypasses the
 * database-name check here (the runtime check below still applies to it); the production host
 * string is refused unconditionally; anything else needs a dev/test-named database or the staging
 * flag. `opts.isTestProcess` must be passed in — see the file-level comment above.
 */
export function mysqlUrlProblem(
  url: string | undefined,
  env: Record<string, string | undefined> = process.env,
  opts: { isTestProcess?: boolean } = {}
): string | null {
  if (!url) return null; // unset: the bridge transport is used instead, nothing to check here.
  if (isProductionRuntime(env)) return null;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return `MYSQL_URL is not a valid URL. ${MYSQL_HOW_TO_FIX}`;
  }
  if (u.protocol !== "mysql:" && u.protocol !== "mysql2:") {
    return `MYSQL_URL must use the mysql:// scheme, not "${u.protocol}". ${MYSQL_HOW_TO_FIX}`;
  }
  const host = u.hostname.toLowerCase();
  if (isProductionMysqlHost(host)) {
    return (
      `Refusing to use MYSQL_URL: this is a local run (NODE_ENV=${env.NODE_ENV ?? "unset"}, not on Vercel) but ` +
      `MYSQL_URL points at ${host}, which is the PRODUCTION host. ${MYSQL_HOW_TO_FIX}`
    );
  }
  if (isLoopbackOrFakeMysqlHost(host)) return null;
  const reason = mysqlDbNameProblem(mysqlUrlDatabaseName(url), host, env, opts);
  if (reason) return `Refusing to use MYSQL_URL as the direct database transport: ${reason} (host ${host}). ${MYSQL_HOW_TO_FIX}`;
  return null;
}

/**
 * Why the database MYSQL_URL actually reached (read back with `SELECT DATABASE()`) may not be
 * used — the runtime half of the guard, mirroring `databaseProblem`, with the same staging escape
 * hatch as `mysqlUrlProblem`. Applies even on a loopback host (the static check above exempts
 * loopback from the connection-string check, but not from this one) — the exact same relationship
 * `bridgeUrlProblem` / `databaseProblem` already have for the bridge.
 */
export function mysqlDatabaseProblem(
  name: string | null | undefined,
  url: string,
  env: Record<string, string | undefined> = process.env,
  opts: { isTestProcess?: boolean } = {}
): string | null {
  if (isProductionRuntime(env)) return null;
  let host = "";
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    // mysqlUrlProblem already refuses an unparsable URL before this can ever run.
  }
  const reason = mysqlDbNameProblem(String(name ?? ""), host, env, opts);
  return reason ? `Refusing to run: MYSQL_URL's direct transport connected to a database where ${reason}. ${MYSQL_HOW_TO_FIX}` : null;
}

/** Throw with the clear message — for startup (next.config.ts) and every direct-transport call. */
export function assertSafeMysqlUrl(
  url: string | undefined,
  env: Record<string, string | undefined> = process.env,
  opts: { isTestProcess?: boolean } = {}
): void {
  const p = mysqlUrlProblem(url, env, opts);
  if (p) throw new Error(p);
}

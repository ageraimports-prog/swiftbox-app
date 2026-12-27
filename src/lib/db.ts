import "server-only";
import { assertSafeBridgeUrl, assertSafeMysqlUrl, databaseProblem, isProductionRuntime, mysqlDatabaseProblem } from "./db-guard";
import { isTestProcess } from "./test-process";
import { isDirectConnectFailure, isDirectTransientReadError, runDirect } from "./mysql-direct";

/**
 * Bridge-backed query interface.
 *
 * MySQL :3306 is firewalled on the legacy host, so all DB access POSTs
 * { sql, params } to the PHP bridge (which runs on the host, where
 * localhost MySQL is reachable) and returns { rows, affectedRows, insertId }.
 *
 *   URL    — process.env.BRIDGE_URL
 *   Header — X-Bridge-Secret: process.env.BRIDGE_SECRET
 *
 * The bridge speaks positional `?` placeholders only. `:named` placeholders
 * in an object params arg are rewritten to positional + an ordered value
 * array before the request goes out. Array params pass through unchanged.
 *
 * Target DB is MySQL 5.6 — no window functions, no CTEs.
 *
 * OPTIONAL DIRECT TRANSPORT (docs/mysql8-direct-transport.md): when
 * process.env.MYSQL_URL is set, callBridge() routes to callDirect() instead,
 * bypassing the PHP bridge entirely in favour of a pooled mysql2 connection
 * (src/lib/mysql-direct.ts). Unset — the default everywhere, including
 * production — nothing below changes at all.
 */

function toPositional(
  sql: string,
  params?: Record<string, unknown> | unknown[]
): { sql: string; values: unknown[] } {
  if (params == null) return { sql, values: [] };
  if (Array.isArray(params)) return { sql, values: params };

  const values: unknown[] = [];
  let out = "";
  let quote: string | null = null;

  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];

    if (quote) {
      out += ch;
      if (ch === "\\" && i + 1 < sql.length) {
        out += sql[i + 1];
        i++;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }

    if (ch === "'" || ch === '"' || ch === "`") {
      quote = ch;
      out += ch;
      continue;
    }

    if (ch === ":" && /[A-Za-z0-9_]/.test(sql[i + 1] ?? "")) {
      let j = i + 1;
      while (j < sql.length && /[A-Za-z0-9_]/.test(sql[j])) j++;
      const name = sql.slice(i + 1, j);
      if (!Object.prototype.hasOwnProperty.call(params, name)) {
        throw new Error(`Missing value for named parameter :${name}`);
      }
      const value = (params as Record<string, unknown>)[name];
      // Matches the PHP bridge's JSON.stringify(params), which turns `undefined` into `null`;
      // mysql2 throws "Bind parameters must not contain undefined" instead, so coerce here to
      // keep the direct transport byte-for-byte with the bridge for this input.
      values.push(value === undefined ? null : value);
      out += "?";
      i = j - 1;
      continue;
    }

    out += ch;
  }

  return { sql: out, values };
}

export type ResultSetHeader = {
  affectedRows: number;
  insertId: number;
};

type BridgeResponse = {
  rows?: unknown[];
  affectedRows?: number;
  insertId?: number;
  error?: string;
};

async function callBridge(
  sql: string,
  params?: Record<string, unknown> | unknown[],
  retry = false
): Promise<BridgeResponse> {
  // OPTIONAL DIRECT TRANSPORT (docs/mysql8-direct-transport.md): set MYSQL_URL to bypass the PHP
  // bridge entirely and talk to MySQL with mysql2. Checked FIRST and unconditionally — when unset,
  // nothing below this branch changes at all, so the bridge path stays byte-for-byte what it was.
  if (process.env.MYSQL_URL) return callDirect(sql, params, retry);
  // LOCAL = DEV DATABASE ONLY (src/lib/db-guard.ts, code-identical with the
  // admin): outside the production runtime the URL must be the dev bridge, and
  // the database it reaches is checked once per process.
  assertSafeBridgeUrl(process.env.BRIDGE_URL);
  if (!isProductionRuntime() && !isFakeBridge(process.env.BRIDGE_URL)) {
    databaseChecked ??= rawCallBridge("SELECT DATABASE() AS d").then((r) => {
      const p = databaseProblem(String((r.rows?.[0] as { d?: unknown } | undefined)?.d ?? ""));
      if (p) throw new Error(p);
    });
    try {
      await databaseChecked;
    } catch (e) {
      databaseChecked = null;
      throw e;
    }
  }
  return rawCallBridge(sql, params);
}

/** Set once per process when the dev database name has been checked. */
let databaseChecked: Promise<void> | null = null;

/** RFC 2606 hosts that tests stub fetch with — no database behind them. */
function isFakeBridge(url: string | undefined): boolean {
  try {
    return new URL(String(url)).hostname.endsWith(".invalid");
  } catch {
    return false;
  }
}

async function rawCallBridge(
  sql: string,
  params?: Record<string, unknown> | unknown[]
): Promise<BridgeResponse> {
  const url = process.env.BRIDGE_URL;
  const secret = process.env.BRIDGE_SECRET;
  if (!url) throw new Error("BRIDGE_URL is not set");
  if (!secret) throw new Error("BRIDGE_SECRET is not set");

  const { sql: positionalSql, values } = toPositional(sql, params);

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Bridge-Secret": secret,
    },
    body: JSON.stringify({ sql: positionalSql, params: values }),
    cache: "no-store",
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Bridge HTTP ${res.status}: ${text.slice(0, 500)}`);
  }

  const data = (await res.json()) as BridgeResponse;
  if (data?.error) throw new Error(`Bridge error: ${data.error}`);
  return data;
}

/**
 * OPTIONAL DIRECT TRANSPORT (docs/mysql8-direct-transport.md). Same two-layer "local = dev
 * database only" guard as `callBridge` above, re-expressed for a MYSQL_URL connection string
 * instead of an HTTP bridge URL: `assertSafeMysqlUrl` checks the connection string itself (host,
 * and the database name it names), then — once, outside the production runtime — `SELECT
 * DATABASE()` is read back over the real connection and checked again with `mysqlDatabaseProblem`,
 * which carries the SAME staging escape hatch as the static check (src/lib/db-guard.ts).
 */
async function callDirect(
  sql: string,
  params?: Record<string, unknown> | unknown[],
  retry = false
): Promise<BridgeResponse> {
  const url = process.env.MYSQL_URL;
  if (!url) throw new Error("MYSQL_URL is not set");
  const testProcess = isTestProcess();
  // Even NODE_ENV=production + VERCEL=1 cannot make a test or verification process exempt from
  // either guard layer: a faked env is used for BOTH checks below, not just the runtime one, so
  // isProductionRuntime(env) can never short-circuit either of them.
  const guardEnv = testProcess ? { ...process.env, NODE_ENV: "test" } : process.env;
  assertSafeMysqlUrl(url, guardEnv, { isTestProcess: testProcess });
  if (!isProductionRuntime() || testProcess) {
    directDatabaseChecked ??= rawCallDirect("SELECT DATABASE() AS d", [], true).then((r) => {
      const name = String((r.rows?.[0] as { d?: unknown } | undefined)?.d ?? "");
      const p = mysqlDatabaseProblem(name, url, guardEnv, { isTestProcess: testProcess });
      if (p) throw new Error(p);
    });
    try {
      await directDatabaseChecked;
    } catch (e) {
      directDatabaseChecked = null; // re-checked (and refused again) on the next call
      throw e;
    }
  }
  return rawCallDirect(sql, params, retry);
}

/** Set once per process when the direct transport's database name has been checked. */
let directDatabaseChecked: Promise<void> | null = null;

/** Backoff between direct-transport retry attempts — short, and multiplied by attempt number. */
const DIRECT_RETRY_DELAY_MS = 200;

/**
 * A READ (`retry: true`) retries any transient connection error (src/lib/mysql-direct.ts's
 * `isDirectTransientReadError`), up to 3 attempts in all. A WRITE retries only when the
 * connection was never established (`isDirectConnectFailure`) — nothing was sent, so re-sending
 * cannot double-apply it — up to 2 attempts. Never logs SQL, parameters, credentials or customer
 * data.
 */
async function rawCallDirect(
  sql: string,
  params?: Record<string, unknown> | unknown[],
  retry = false
): Promise<BridgeResponse> {
  const url = process.env.MYSQL_URL;
  if (!url) throw new Error("MYSQL_URL is not set");
  const { sql: positionalSql, values } = toPositional(sql, params);
  for (let attempt = 0; ; attempt++) {
    try {
      return await runDirect(url, positionalSql, values);
    } catch (error) {
      const connect = isDirectConnectFailure(error);
      const transient = retry ? isDirectTransientReadError(error) : connect;
      const attempts = retry ? 3 : 2;
      if (!transient || attempt + 1 >= attempts) throw error;
      console.warn(retry ? "[mysql-direct] read retry" : "[mysql-direct] write retry (connection never opened)", {
        attempt: attempt + 1,
        code: error instanceof Error ? (error as { code?: string }).code ?? error.name : "unknown",
      });
      await new Promise((resolve) => setTimeout(resolve, DIRECT_RETRY_DELAY_MS * (attempt + 1)));
    }
  }
}

/** Run a SELECT and return typed rows. Use :named placeholders. */
export async function query<T = Record<string, unknown>>(
  sql: string,
  params?: Record<string, unknown> | unknown[]
): Promise<T[]> {
  const data = await callBridge(sql, params, /* retry */ true);
  return (data.rows ?? []) as T[];
}

/** Run an INSERT/UPDATE/DELETE and return the raw result header. */
export async function execute(
  sql: string,
  params?: Record<string, unknown> | unknown[]
): Promise<ResultSetHeader> {
  const data = await callBridge(sql, params, /* retry */ false);
  return {
    affectedRows: data.affectedRows ?? 0,
    insertId: data.insertId ?? 0,
  };
}

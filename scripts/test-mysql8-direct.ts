/**
 * Optional direct MySQL transport (MYSQL_URL) — src/lib/mysql-direct.ts + the db-guard.ts /
 * src/lib/db.ts wiring. NO real database, NO network: the bridge path is stubbed via `fetch`
 * and the direct path is stubbed via `__setDirectPoolFactoryForTests` (src/lib/mysql-direct.ts) —
 * nothing here ever opens a real TCP connection, to mysql2 or otherwise.
 *
 *   npx tsx scripts/test-mysql8-direct.ts
 *   (re-runs itself with --conditions=react-server, which src/lib/mysql-direct.ts needs)
 */
import assert from "node:assert/strict";

// src/lib/mysql-direct.ts is `server-only`, which only loads under Node's `react-server` export
// condition. So that plain `npx tsx scripts/test-mysql8-direct.ts` works too, re-run this file
// once with that condition.
if (!process.execArgv.some((a) => a.includes("react-server")) && !(process.env.NODE_OPTIONS ?? "").includes("react-server")) {
  const { spawnSync } = require("node:child_process") as typeof import("node:child_process");
  const rerun = spawnSync(process.execPath, ["--conditions=react-server", ...process.execArgv, ...process.argv.slice(1)], { stdio: "inherit" });
  process.exit(rerun.status ?? 1);
}
import type { DirectPool, DirectTypeCastField } from "../src/lib/mysql-direct";

// This file's own name matches src/lib/test-process.ts's test-file pattern, so isTestProcess() is
// true for everything below — exactly what the guard checks must hold up against.
process.env.BRIDGE_URL = "http://127.0.0.1/api-bridge-dev/bridge.php";
process.env.BRIDGE_SECRET = "test-secret-not-real";
delete process.env.VERCEL;
delete process.env.MYSQL_URL;
delete process.env.MYSQL_URL_ALLOW_STAGING;
delete process.env.MYSQL_SESSION_SQL_MODE;
delete process.env.MYSQL_URL_POOL_SIZE;
delete process.env.MYSQL_POOL_LIMIT;

let checks = 0;
const step = async (name: string, fn: () => Promise<void> | void) => {
  try {
    await fn();
    checks++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    console.error(`  ✗ ${name}`);
    throw e;
  }
};

(async () => {
  const guard = await import("../src/lib/db-guard");

  console.log("db-guard.ts — mysqlUrlProblem / mysqlDatabaseProblem / assertSafeMysqlUrl");

  await step("MYSQL_URL unset: no problem, at any env", () => {
    assert.equal(guard.mysqlUrlProblem(undefined), null);
    assert.equal(guard.mysqlUrlProblem(undefined, { NODE_ENV: "production", VERCEL: "1" }), null);
  });

  await step("malformed URL is refused, never echoing a password", () => {
    const p = guard.mysqlUrlProblem("not a url at all");
    assert.ok(p && /not a valid URL/.test(p));
    assert.doesNotMatch(p!, /hunter2/);
  });

  await step("wrong scheme is refused", () => {
    const p = guard.mysqlUrlProblem("postgres://user:hunter2@127.0.0.1:5432/swiftbox_dev");
    assert.ok(p && /mysql:\/\/ scheme/.test(p));
    assert.doesNotMatch(p!, /hunter2/);
  });

  await step("production host is refused outside production runtime, whatever the database name", () => {
    for (const host of ["livetracker.swiftboxtt.com", "db.smarthost.example.com", "my-smartinfosys-box"]) {
      const p = guard.mysqlUrlProblem(`mysql://user:hunter2@${host}:3306/swiftbox_dev`);
      assert.ok(p && /PRODUCTION host/.test(p), `${host} should be refused`);
      assert.doesNotMatch(p!, /hunter2/);
    }
  });

  await step("production host is refused even with the staging flag set", () => {
    const p = guard.mysqlUrlProblem(
      "mysql://user:hunter2@livetracker.swiftboxtt.com:3306/swiftbox_staging",
      { [guard.MYSQL_URL_ALLOW_STAGING_ENV]: "1" }
    );
    assert.ok(p && /PRODUCTION host/.test(p));
  });

  await step("a non-production, non-loopback host with a PRODUCTION-named database is refused with no flag", () => {
    const p = guard.mysqlUrlProblem("mysql://user:hunter2@staging-mysql8.internal:3306/swiftbox_new_live_track");
    assert.ok(p && /PRODUCTION database/.test(p));
    assert.doesNotMatch(p!, /hunter2/);
  });

  await step("…the hyphenated production name is caught too", () => {
    const p = guard.mysqlUrlProblem("mysql://user@staging-mysql8.internal:3306/swiftbox-live-track");
    assert.ok(p && /PRODUCTION database/.test(p));
  });

  await step("staging flag + a non-production host ALLOWS the production-named database", () => {
    const p = guard.mysqlUrlProblem(
      "mysql://user@staging-mysql8.internal:3306/swiftbox_new_live_track",
      { [guard.MYSQL_URL_ALLOW_STAGING_ENV]: "1" }
    );
    assert.equal(p, null);
  });

  await step("…but NEVER for a test or verification process, even with the flag set", () => {
    const p = guard.mysqlUrlProblem(
      "mysql://user@staging-mysql8.internal:3306/swiftbox_new_live_track",
      { [guard.MYSQL_URL_ALLOW_STAGING_ENV]: "1" },
      { isTestProcess: true }
    );
    assert.ok(p && /test or verification process may never use/.test(p));
  });

  await step("a non-dev/test, non-production, arbitrary database name is refused with no flag", () => {
    const p = guard.mysqlUrlProblem("mysql://user@staging-mysql8.internal:3306/some_other_schema");
    assert.ok(p && /not a dev\/test database/.test(p));
  });

  await step("…but allowed once the staging flag is set, for a test process too", () => {
    assert.equal(
      guard.mysqlUrlProblem(
        "mysql://user@staging-mysql8.internal:3306/some_other_schema",
        { [guard.MYSQL_URL_ALLOW_STAGING_ENV]: "1" },
        { isTestProcess: true }
      ),
      null
    );
  });

  await step("a dev/test-named database on a non-production host needs no flag at all", () => {
    for (const name of ["swiftbox_dev", "swiftbox_test", "SWIFTBOX_DEV_COPY"]) {
      assert.equal(guard.mysqlUrlProblem(`mysql://user@staging-mysql8.internal:3306/${name}`), null);
    }
  });

  await step("loopback bypasses the static connection-string check, whatever the database name", () => {
    for (const host of ["localhost", "127.0.0.1", "mysql56.invalid"]) {
      assert.equal(guard.mysqlUrlProblem(`mysql://user@${host}:3306/anything_at_all`), null);
    }
  });

  await step("…but the RUNTIME check (what SELECT DATABASE() actually answered) still refuses it", () => {
    const p = guard.mysqlDatabaseProblem("anything_at_all", "mysql://user@127.0.0.1:3306/placeholder");
    assert.ok(p && /not a dev\/test database/.test(p));
  });

  await step("the runtime check agrees with the static one for a dev-named database", () => {
    assert.equal(guard.mysqlDatabaseProblem("swiftbox_dev", "mysql://user@127.0.0.1:3306/placeholder"), null);
  });

  await step("real production runtime bypasses every check, any host, any database", () => {
    const prodEnv = { NODE_ENV: "production", VERCEL: "1" };
    assert.equal(guard.mysqlUrlProblem("mysql://user@livetracker.swiftboxtt.com:3306/swiftbox_new_live_track", prodEnv), null);
    assert.equal(guard.mysqlDatabaseProblem("swiftbox_new_live_track", "mysql://user@livetracker.swiftboxtt.com:3306/x", prodEnv), null);
  });

  await step("assertSafeMysqlUrl throws the exact mysqlUrlProblem() text, and only that", () => {
    assert.throws(() => guard.assertSafeMysqlUrl("mysql://user@staging.internal:3306/other"), (e: unknown) => {
      assert.ok(e instanceof Error);
      assert.equal(e.message, guard.mysqlUrlProblem("mysql://user@staging.internal:3306/other"));
      return true;
    });
    assert.doesNotThrow(() => guard.assertSafeMysqlUrl("mysql://user@127.0.0.1:3306/swiftbox_dev"));
  });

  console.log("src/lib/mysql-direct.ts — return-shape normalisation (pure)");

  const direct = await import("../src/lib/mysql-direct");

  await step("normalizeDirectCell: numbers, booleans and buffers become strings; null stays null", () => {
    assert.equal(direct.normalizeDirectCell(null), null);
    assert.equal(direct.normalizeDirectCell(undefined), null);
    assert.equal(direct.normalizeDirectCell(42), "42");
    assert.equal(direct.normalizeDirectCell(3.5), "3.5");
    assert.equal(direct.normalizeDirectCell(true), "1");
    assert.equal(direct.normalizeDirectCell(false), "0");
    assert.equal(direct.normalizeDirectCell(BigInt("9007199254740993")), "9007199254740993"); // beyond Number.MAX_SAFE_INTEGER, exact via BigInt
    assert.equal(direct.normalizeDirectCell(Buffer.from("hello", "utf8")), "hello");
    assert.equal(direct.normalizeDirectCell("already a string"), "already a string");
  });

  const fakeField = (type: string, stringValue: () => string | null): DirectTypeCastField => ({
    type: type as DirectTypeCastField["type"],
    string: (() => stringValue()) as DirectTypeCastField["string"],
  });
  const throwing = () => { throw new Error("should not be called for this type"); };

  await step("directTypeCast reads field.string() for TINY/SHORT/LONG/INT24/YEAR/FLOAT/DOUBLE — never re-strings a JS number", () => {
    for (const type of ["TINY", "SHORT", "LONG", "INT24", "YEAR", "FLOAT", "DOUBLE"]) {
      const serverText = `${type}-exact-text`;
      const out = direct.directTypeCast(fakeField(type, () => serverText), () => 123.456);
      assert.equal(out, serverText, `${type} should use field.string(), not next()`);
    }
  });

  await step("directTypeCast reads JSON columns with utf8 encoding explicitly", () => {
    let seenEncoding: unknown;
    const field: DirectTypeCastField = {
      type: "JSON" as DirectTypeCastField["type"],
      string: ((enc?: string) => { seenEncoding = enc; return '{"a":1}'; }) as DirectTypeCastField["string"],
    };
    assert.equal(direct.directTypeCast(field, throwing), '{"a":1}');
    assert.equal(seenEncoding, "utf8");
  });

  await step("directTypeCast leaves DATE/DATETIME/TIMESTAMP alone (dateStrings:true already made them strings)", () => {
    const out = direct.directTypeCast(fakeField("DATETIME", throwing), () => "2026-12-01 10:00:00");
    assert.equal(out, "2026-12-01 10:00:00");
  });

  await step("directTypeCast leaves VARCHAR/CHAR/ENUM/DECIMAL already-string columns untouched", () => {
    for (const type of ["VARCHAR", "STRING", "ENUM", "DECIMAL", "NEWDECIMAL", "TIME"]) {
      assert.equal(direct.directTypeCast(fakeField(type, throwing), () => "as-is"), "as-is");
    }
  });

  await step("directTypeCast turns a BLOB/BINARY Buffer into utf8 text", () => {
    const out = direct.directTypeCast(fakeField("BLOB", throwing), () => Buffer.from("raw bytes", "utf8"));
    assert.equal(out, "raw bytes");
  });

  await step("directTypeCast passes NULL straight through for every type", () => {
    assert.equal(direct.directTypeCast(fakeField("VARCHAR", throwing), () => null), null);
  });

  await step("buildSessionSetupSql always sets Trinidad time; sql_mode only when the env var is set", () => {
    assert.equal(direct.buildSessionSetupSql({}), "SET time_zone = '-04:00'");
    assert.equal(direct.buildSessionSetupSql({ MYSQL_SESSION_SQL_MODE: "" }), "SET time_zone = '-04:00', sql_mode = ''");
    assert.equal(
      direct.buildSessionSetupSql({ MYSQL_SESSION_SQL_MODE: "STRICT_TRANS_TABLES" }),
      "SET time_zone = '-04:00', sql_mode = 'STRICT_TRANS_TABLES'"
    );
    // a quote in the mode string cannot break out of the literal
    assert.equal(direct.buildSessionSetupSql({ MYSQL_SESSION_SQL_MODE: "a'b" }), "SET time_zone = '-04:00', sql_mode = 'a\\'b'");
  });

  await step("directConnectionLimit: low serverless default, env-overridable, rejects nonsense", () => {
    assert.equal(direct.directConnectionLimit({}), 3);
    assert.equal(direct.directConnectionLimit({ MYSQL_POOL_LIMIT: "4" }), 4);
    assert.equal(direct.directConnectionLimit({ MYSQL_URL_POOL_SIZE: "3" }), 3);
    assert.equal(direct.directConnectionLimit({ MYSQL_POOL_LIMIT: "2", MYSQL_URL_POOL_SIZE: "6" }), 2);
    assert.equal(direct.directConnectionLimit({ MYSQL_POOL_LIMIT: "0", MYSQL_URL_POOL_SIZE: "6" }), 6);
    assert.equal(direct.directConnectionLimit({ MYSQL_URL_POOL_SIZE: "0" }), 3);
    assert.equal(direct.directConnectionLimit({ MYSQL_URL_POOL_SIZE: "not a number" }), 3);
    assert.equal(direct.directConnectionLimit({ MYSQL_POOL_LIMIT: "500" }), 3);
  });

  await step("directMaxIdle: at most 1 idle connection, always below the pool limit", () => {
    assert.equal(direct.DIRECT_POOL_MAX_IDLE, 1);
    assert.equal(direct.DIRECT_POOL_IDLE_TIMEOUT_MS, 30_000);
    assert.equal(direct.directMaxIdle(3), 1);
    assert.equal(direct.directMaxIdle(2), 1);
    assert.equal(direct.directMaxIdle(1), 0);
  });

  await step("isDirectConnectFailure / isDirectTransientReadError recognise the documented code sets", () => {
    const coded = (code: string) => Object.assign(new Error("x"), { code });
    for (const code of ["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "EHOSTUNREACH", "ENETUNREACH"]) {
      assert.ok(direct.isDirectConnectFailure(coded(code)), code);
      assert.ok(direct.isDirectTransientReadError(coded(code)), code);
    }
    for (const code of ["PROTOCOL_CONNECTION_LOST", "ECONNRESET", "ETIMEDOUT", "EPIPE", "ER_GET_CONNECTION_TIMEOUT"]) {
      assert.ok(!direct.isDirectConnectFailure(coded(code)), `${code} must not be write-safe`);
      assert.ok(direct.isDirectTransientReadError(coded(code)), `${code} must be read-retryable`);
    }
    assert.ok(!direct.isDirectConnectFailure(new Error("plain")));
    assert.ok(!direct.isDirectTransientReadError(new Error("plain")));
  });

  console.log("src/lib/db.ts integration — routing, guard wiring, placeholders, pool reuse, retries");

  // ---- the bridge path's own transport, stubbed exactly like the existing fake-bridge tests ----
  type FetchCall = { url: string; body: { sql: string; params?: unknown[] } };
  const fetchCalls: FetchCall[] = [];
  let bridgeAnswer: () => { rows?: unknown[]; affectedRows?: number; insertId?: number } = () => ({ rows: [] });
  globalThis.fetch = (async (url: unknown, init?: { body?: unknown }) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as { sql: string; params?: unknown[] };
    fetchCalls.push({ url: String(url), body });
    // src/lib/db.ts's own "is this the dev database?" check (databaseChecked) asks this over the
    // SAME stub — answer it with a dev-safe name so it never gets in the way of the scenario under test.
    if (/^SELECT DATABASE\(\) AS d$/.test(body.sql)) return new Response(JSON.stringify({ rows: [{ d: "swiftbox_dev" }] }), { status: 200 });
    return new Response(JSON.stringify(bridgeAnswer()), { status: 200 });
  }) as typeof fetch;

  // ---- the direct path's pool, stubbed via the module's own test seam (no mysql2, no network) ----
  type DirectCall = { url: string; sql: string; values: unknown[] };
  type FakePool = DirectPool & { calls: DirectCall[]; ended: boolean };
  const poolsMade: FakePool[] = [];
  let poolHandlers: Array<(sql: string, values: unknown[]) => [unknown, unknown]> = [];

  function makeFakePool(url: string): FakePool {
    const pool: FakePool = {
      calls: [],
      ended: false,
      async query(sql, values) {
        pool.calls.push({ url, sql, values });
        for (const handler of poolHandlers) {
          try {
            return handler(sql, values);
          } catch (e) {
            if (e instanceof Error && e.message === "__next_handler__") continue;
            throw e;
          }
        }
        throw new Error(`fake pool: no handler for ${sql}`);
      },
      async end() {
        pool.ended = true;
      },
    };
    poolsMade.push(pool);
    return pool;
  }

  let factoryCalls = 0;
  direct.__setDirectPoolFactoryForTests(async (url: string) => {
    factoryCalls++;
    return makeFakePool(url);
  });

  const db = await import("../src/lib/db");

  // helper: a handler that answers SELECT DATABASE() with a fixed name, otherwise defers
  const databaseHandler = (name: string) => (sql: string, _values: unknown[]): [unknown, unknown] => {
    if (/^SELECT DATABASE\(\) AS d$/.test(sql)) return [[{ d: name }], undefined];
    throw new Error("__next_handler__");
  };

  await step("B9 — the runtime guard runs over the direct pool and refuses before the real statement", async () => {
    process.env.MYSQL_URL = "mysql://user@staging-mysql8.internal:3306/swiftbox_dev"; // passes the STATIC check…
    poolHandlers = [databaseHandler("some_random_schema")]; // …but the server actually answers an unsafe name
    await assert.rejects(db.query("SELECT 1 AS x"), /not a dev\/test database/);
    const pool = poolsMade.at(-1)!;
    assert.deepEqual(pool.calls.map((c) => c.sql), ["SELECT DATABASE() AS d"]); // the real statement never ran
    assert.equal(fetchCalls.length, 0); // and the bridge was never touched
    poolHandlers = [];
  });

  await step("B1 — with a safe database name, the real statement runs on the direct pool, never the bridge", async () => {
    process.env.MYSQL_URL = "mysql://user@staging-mysql8.internal:3306/swiftbox_dev";
    poolHandlers = [
      databaseHandler("swiftbox_dev"),
      (sql, values) => {
        if (/^SELECT \? AS y$/.test(sql)) return [[{ y: values[0] }], undefined];
        throw new Error("__next_handler__");
      },
    ];
    const before = fetchCalls.length;
    const rows = await db.query<{ y: unknown }>("SELECT :x AS y", { x: 1 });
    assert.deepEqual(rows, [{ y: 1 }]);
    assert.equal(fetchCalls.length, before); // still untouched
    const pool = poolsMade.at(-1)!;
    const real = pool.calls.find((c) => c.sql === "SELECT ? AS y");
    assert.ok(real, "named placeholder was rewritten to positional ? on the direct path too");
    assert.deepEqual(real!.values, [1]);
  });

  await step("an explicit `undefined` named-param value is coerced to null, like the bridge's JSON.stringify would", async () => {
    process.env.MYSQL_URL = "mysql://user@staging-mysql8.internal:3306/swiftbox_dev";
    poolHandlers = [
      databaseHandler("swiftbox_dev"),
      (sql, values) => {
        if (/^SELECT \? AS y$/.test(sql)) return [[{ y: values[0] }], undefined];
        throw new Error("__next_handler__");
      },
    ];
    const rows = await db.query<{ y: unknown }>("SELECT :x AS y", { x: undefined });
    assert.deepEqual(rows, [{ y: null }]);
    const pool = poolsMade.at(-1)!;
    const real = pool.calls.filter((c) => c.sql === "SELECT ? AS y").at(-1);
    assert.deepEqual(real!.values, [null], "undefined became null, not dropped or left as undefined");
  });

  await step("a genuinely missing named-param key still throws, even though `undefined` is now allowed", async () => {
    await assert.rejects(db.query("SELECT :missing AS y", {}), /Missing value for named parameter :missing/);
  });

  await step("pool reuse: the SAME MYSQL_URL returns the identical pool object; the factory ran once more than before", async () => {
    const before = factoryCalls;
    const before2 = poolsMade.length;
    await db.query("SELECT ? AS y", [2]);
    await db.query("SELECT ? AS y", [3]);
    assert.equal(factoryCalls, before, "no new pool for the same URL");
    assert.equal(poolsMade.length, before2);
  });

  await step("a changed MYSQL_URL ends the old pool and makes a new one", async () => {
    const oldPool = poolsMade.at(-1)!;
    process.env.MYSQL_URL = "mysql://user@staging-mysql8.internal:3307/swiftbox_dev"; // different port = different URL
    poolHandlers = [(sql, values) => {
      if (/^SELECT \? AS y$/.test(sql)) return [[{ y: values[0] }], undefined];
      throw new Error("__next_handler__");
    }];
    await db.query("SELECT ? AS y", [4]);
    assert.ok(oldPool.ended, "the previous pool was ended");
    assert.notEqual(poolsMade.at(-1), oldPool);
  });

  await step("execute() routes through the direct transport too, with numeric affectedRows/insertId", async () => {
    poolHandlers = [(sql) => {
      if (/^INSERT INTO x/.test(sql)) return [{ affectedRows: 1, insertId: 42 }, undefined];
      throw new Error("__next_handler__");
    }];
    const header = await db.execute("INSERT INTO x (a) VALUES (?)", [1]);
    assert.deepEqual(header, { affectedRows: 1, insertId: 42 });
    assert.equal(typeof header.affectedRows, "number");
    assert.equal(typeof header.insertId, "number");
  });

  await step("a WRITE retries only a connection that was never opened — succeeds on the retry", async () => {
    let attempts = 0;
    poolHandlers = [(sql) => {
      if (!/^INSERT INTO retryme/.test(sql)) throw new Error("__next_handler__");
      attempts++;
      if (attempts === 1) throw Object.assign(new Error("refused"), { code: "ECONNREFUSED" });
      return [{ affectedRows: 1, insertId: 0 }, undefined];
    }];
    const header = await db.execute("INSERT INTO retryme (a) VALUES (?)", [1]);
    assert.equal(attempts, 2);
    assert.equal(header.affectedRows, 1);
  });

  await step("a WRITE does NOT retry a maybe-already-sent error (ECONNRESET) — fails on the first attempt", async () => {
    let attempts = 0;
    poolHandlers = [(sql) => {
      if (!/^INSERT INTO neverretry/.test(sql)) throw new Error("__next_handler__");
      attempts++;
      throw Object.assign(new Error("reset"), { code: "ECONNRESET" });
    }];
    await assert.rejects(db.execute("INSERT INTO neverretry (a) VALUES (?)", [1]), /reset/);
    assert.equal(attempts, 1);
  });

  await step("a READ retries a broader set of transient errors (ECONNRESET included) and succeeds", async () => {
    let attempts = 0;
    poolHandlers = [(sql) => {
      if (!/^SELECT \* FROM retryread/.test(sql)) throw new Error("__next_handler__");
      attempts++;
      if (attempts === 1) throw Object.assign(new Error("reset"), { code: "ECONNRESET" });
      return [[{ ok: 1 }], undefined];
    }];
    const rows = await db.query("SELECT * FROM retryread");
    assert.equal(attempts, 2);
    assert.deepEqual(rows, [{ ok: 1 }]);
  });

  await step("a READ gives up after exhausting its bounded attempts", async () => {
    let attempts = 0;
    poolHandlers = [(sql) => {
      if (!/^SELECT \* FROM alwaysbroken/.test(sql)) throw new Error("__next_handler__");
      attempts++;
      throw Object.assign(new Error("reset"), { code: "ECONNRESET" });
    }];
    await assert.rejects(db.query("SELECT * FROM alwaysbroken"), /reset/);
    assert.equal(attempts, 3, "3 attempts in all for a read, then give up");
  });

  await step("fallback: with MYSQL_URL unset, query()/execute() go through the bridge, never the direct factory", async () => {
    delete process.env.MYSQL_URL;
    const beforeFactory = factoryCalls;
    const beforeFetch = fetchCalls.length;
    bridgeAnswer = () => ({ rows: [{ ok: "yes" }] });
    const rows = await db.query<{ ok: string }>("SELECT 1");
    assert.deepEqual(rows, [{ ok: "yes" }]);
    assert.equal(factoryCalls, beforeFactory, "the direct pool factory must not be touched");
    // at least one real fetch happened on the bridge (this is the FIRST bridge call of the whole
    // run, so the bridge's own one-time "is this the dev database?" check also fires here — that
    // is the bridge path's existing, untouched behaviour, not something this feature adds).
    assert.ok(fetchCalls.length > beforeFetch);
  });

  direct.__setDirectPoolFactoryForTests(null);

  console.log(`${checks} checks passed`);
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

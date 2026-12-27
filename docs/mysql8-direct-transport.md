# Optional direct MySQL transport (`MYSQL_URL`)

Everything in this repo talks to MySQL through the PHP bridge (`src/lib/db.ts`), because port 3306
is firewalled on the production host. `MYSQL_URL` is the one sanctioned way to bypass that bridge
and talk to a MySQL 8 (or any reachable MySQL) server directly, with `mysql2`.

**It is entirely optional.** Unset (the default everywhere, including production), `src/lib/db.ts`
behaves exactly as it always has — the bridge path is untouched, and `mysql2` is never even
imported. Everything below only matters once `MYSQL_URL` is set.

## What it is for

A MySQL 8 target (e.g. a staging box, or a future host that isn't behind the firewalled bridge)
that this app can reach directly over TCP. Set:

```
MYSQL_URL=mysql://user:password@host:3306/database_name
```

and every `query()` / `execute()` call in `src/lib/db.ts` routes through `src/lib/mysql-direct.ts`
instead of the bridge.

## The safety guard — "local = dev database only", extended to MYSQL_URL

The existing rule (CLAUDE.md, "LOCAL = DEV DATABASE ONLY") is: a local run (not Vercel production)
must reach a dev/test database, never production, and there is no override. `MYSQL_URL` gets the
**same** two-layer guard as `BRIDGE_URL`, in `src/lib/db-guard.ts`:

1. **Static check — `mysqlUrlProblem(url, env, opts)`.** Before anything connects: is the URL
   parseable, is the scheme `mysql:`, and (outside real Vercel production) is the host/database
   combination safe?
   - The **production host** (`livetracker.swiftboxtt.com`, or anything containing `smarthost` /
     `smartinfosys`) is **always refused** outside real production runtime — no flag changes this.
   - **Loopback** (`localhost`, `127.0.0.1`, `::1`, or a `.invalid` test-fixture host) is always
     allowed at this layer, whatever the database name in the connection string says. (The
     *runtime* check below still applies to it — see "why two layers" below.)
   - Anything else needs the database name in the connection string to contain `dev` or `test`
     (case-insensitive), **or** the staging escape hatch (next point).
2. **Runtime check — `mysqlDatabaseProblem(name, url, env, opts)`.** Once, per process, outside
   real production: `src/lib/db.ts` runs `SELECT DATABASE() AS d` over the real connection and
   checks the name it actually got back, with the exact same rules as the static check. This
   mirrors what the bridge path already does with `databaseProblem()` after `SELECT DATABASE()` —
   belt and braces, in case the connection string's own database segment doesn't match what the
   server handed back.

### The staging escape hatch

`MYSQL_URL_ALLOW_STAGING=1` lets MYSQL_URL point at **any** database name — including one that
happens to be named exactly like the production database — on a host that is **not** the
production host. This exists for one reason: a staging MySQL 8 box, seeded from a copy of the
production schema, may carry that database's original name. Without the flag, such a box would be
refused by the "must be named dev/test" rule even though it is obviously not production (it isn't
reachable as the production host).

The flag:
- **Never** applies to the production host string itself. No flag, and no environment variable,
  makes `livetracker.swiftboxtt.com` (or a `smarthost`/`smartinfosys` host) usable outside real
  production.
- **Never** lets a **test or verification process** (`src/lib/test-process.ts` — anything whose
  own filename matches `test-*`, `verify-*` or `run-tests.*`) reach a database literally named
  `swiftbox_new_live_track` or `swiftbox-live-track`, even with the flag set. A staging smoke-test
  script — which, by its own filename, is likely to be treated as a test process by
  `src/lib/test-process.ts` — can still use the flag to reach a staging box whose database carries
  **any other name** (including one that isn't `dev`/`test`-named); it can never use it to reach
  the two literal production names.

Both guard functions take an explicit `opts.isTestProcess` flag rather than importing
`src/lib/test-process.ts` themselves, because `src/lib/db-guard.ts` is documented as
**code-identical in three repos** (SwiftboxAdmin, SwiftboxApp, the website) and stays import-free
so it can be copied verbatim. `src/lib/db.ts` computes the flag with `isTestProcess()` and passes
it in.

### Why two layers, and why loopback only skips one of them

This exactly mirrors the bridge's own architecture: `bridgeUrlProblem()` lets a loopback or
`.invalid` `BRIDGE_URL` through at the URL-check layer, but the **separate** runtime check
(`databaseProblem()`, over `SELECT DATABASE()`) still applies to whatever it actually connects to.
A loopback MySQL instance could, in principle, be seeded with a database that isn't
dev/test-named — the runtime check catches that, the same way it always has for the bridge.

### Even production flags can't fool a test process

Both the static and the runtime check are run with a **faked environment** when
`isTestProcess()` is true (`{ ...process.env, NODE_ENV: "test" }`), not the real `process.env`.
Without this, a test process that happened to be started with `NODE_ENV=production VERCEL=1` set
would make `isProductionRuntime(env)` return `true` and skip the guard entirely.

### Where the guard runs

- `next.config.ts`: `assertSafeMysqlUrl(process.env.MYSQL_URL, ...)` at startup, exactly like
  `assertSafeBridgeUrl` — refuses to start `next dev`/`next build`/`next start` with an unsafe
  `MYSQL_URL`. A no-op when `MYSQL_URL` is unset.
- `src/lib/db.ts`: every call, via the new `callDirect()` (the direct-transport sibling of the
  existing `callBridge()`), which is reached **only** when `process.env.MYSQL_URL` is set — checked
  first, before any bridge-specific logic runs, so the bridge path is completely unaffected when
  the variable is absent.

## Return-shape matching — "every column comes back as a string"

The bridge is PHP `mysqli` prepared statements + `fetch_assoc()` + `json_encode()`, **without**
`MYSQLI_OPT_INT_AND_FLOAT_NATIVE` set. That option, left off, is what makes every non-null column
value come back as a **string** — integers, floats, decimals, dates, everything.
`src/lib/mysql-direct.ts` reproduces that:

- **`dateStrings: true`** on the pool — `DATE`/`DATETIME`/`TIMESTAMP` come back as the canonical
  `YYYY-MM-DD[ HH:MM:SS]` text, never a JS `Date`.
- **`supportBigNumbers: true, bigNumberStrings: true`** — `BIGINT` (`LONGLONG`) columns come back as
  an exact string from mysql2's own default decode, never a JS number that could lose precision
  above `Number.MAX_SAFE_INTEGER`.
- **`DECIMAL`/`NEWDECIMAL`** are already strings in mysql2's default decode (no `decimalNumbers`
  option is set), so money columns need no special handling at all.
- **A custom `typeCast` (`directTypeCast`)** handles what's left:
  - `TINY` / `SHORT` / `LONG` / `INT24` / `YEAR` / `FLOAT` / `DOUBLE` — mysql2's *default* decode for
    these is a JS number. Re-stringifying a parsed JS number (`String(aFloat)`) is not always what
    the server actually sent (scientific notation, trailing-zero differences). Instead,
    `directTypeCast` calls `field.string()`, which reads the exact length-coded text the server put
    on the wire. This is only correct because the pool uses `pool.query()` (the TEXT protocol),
    never `pool.execute()` (the prepared-statement / BINARY protocol) — see "Why `query()`, not
    `execute()`" below.
  - `JSON` — MySQL reports JSON columns under the `BINARY` charset even though the content is utf8
    text (a documented `mysql2` caveat). `directTypeCast` reads it with `field.string("utf8")`
    explicitly, rather than the BINARY-charset default.
  - Everything else (`VARCHAR`, `CHAR`, `ENUM`, `SET`, `TIME`, `VAR_STRING`, `STRING`, and — already
    a string from `dateStrings`/default decode — `DATE`/`DATETIME`/`TIMESTAMP`/`DECIMAL`) passes
    through unchanged.
  - A genuine `BLOB` / `BINARY` / `VARBINARY` / `BIT` column decodes to a `Buffer` by default
    (its charset is reported as `BINARY`); `normalizeDirectCell` converts it with
    `.toString("utf8")`. A deliberate simplification, not a perfect match — flagged here in case
    this schema ever stores genuine non-UTF-8 binary data in a queried column.
  - `GEOMETRY` / `VECTOR` columns are not used anywhere in this schema and are not specially
    handled.
  - `NULL` stays `null` throughout.

### Why `pool.query()`, not `pool.execute()`

`src/lib/mysql-direct.ts` always calls `pool.query(sql, values)`, **never** `pool.execute()`.
`pool.query()` uses MySQL's TEXT protocol, where every value — numeric or not — is transmitted as
length-prefixed ASCII text; `pool.execute()` uses the prepared-statement BINARY protocol, where
numeric columns are transmitted as genuinely binary-encoded values and decoded differently. The
`field.string()` read described above is only exactly "the server's own text" because of the TEXT
protocol. `?` placeholders are still parameterized (client-side escaping by mysql2, not naive
string interpolation) — this is not a SQL-injection relaxation, just a choice between two
equally-safe MySQL wire protocols.

### `affectedRows` — matched rows vs. changed rows (`CLIENT_FOUND_ROWS`)

`mysqli` (the bridge) does **not** set `CLIENT_FOUND_ROWS`, so its `affected_rows` for an `UPDATE`
counts rows that were actually **changed**. `mysql2` enables `CLIENT_FOUND_ROWS` by **default**, so
its `affectedRows` would otherwise count rows **matched** by the `WHERE` clause. Fixed by passing
`flags: ["-FOUND_ROWS"]` to `createPool()`, which negates that one default flag — `affectedRows`
then means exactly what the bridge's `affected_rows` means.

`insertId` is always a plain JS number in both transports; no special handling needed.

## Session setup — Trinidad time, and `sql_mode` left alone by default

Every PHP bridge connection runs `SET time_zone = '-04:00'` right after connecting (Trinidad time,
no daylight saving). The direct pool does the same: `pool.on("connection", ...)` fires once per
**new** physical connection, before it is handed back to whatever requested it, so the `SET`
statement is always first on that connection's command queue.

**`sql_mode` is left at the target server's own default unless `MYSQL_SESSION_SQL_MODE` is set
explicitly.** MySQL 8.4's shipped default `sql_mode` includes `ONLY_FULL_GROUP_BY` and
`STRICT_TRANS_TABLES`, stricter than the live MySQL 5.6 host (`NO_ENGINE_SUBSTITUTION` only) and
the legacy PHP admin's own connection (`sql_mode = ""`, explicitly non-strict). Silently forcing
either default here would be a real behaviour change (a strict session can refuse a write a
non-strict one accepts) — so this module does neither by default. If a given `MYSQL_URL` target
needs a specific mode, set:

```
MYSQL_SESSION_SQL_MODE=NO_ENGINE_SUBSTITUTION
```

(An empty string, `MYSQL_SESSION_SQL_MODE=`, is honoured too — it is NOT the same as leaving the
variable unset: unset means "don't touch `sql_mode` at all"; set-to-empty means "explicitly make
this session non-strict".) The value is quoted as a MySQL string literal with the obvious escaping
(backslash and single quote); it is never interpolated unescaped into the `SET` statement.

**Charset:** `charset: "utf8"` is set explicitly on the pool (mysql2 would otherwise default to
`utf8mb4`). This matches the bridge's `$mysqli->set_charset('utf8')` — the live 3-byte `utf8`, not
`utf8mb4`.

## Pool lifecycle

- **Lazy import.** `await import("mysql2/promise")` only happens inside the real pool factory,
  which itself is only ever reached when `MYSQL_URL` is set. The bridge path never triggers it.
- **Singleton, cached on `globalThis`** (`__swiftboxMysqlDirectPool__`), so Next.js dev-mode HMR /
  module reloads reuse the same pool instead of leaking a new one on every reload. Keyed by the
  connection string.
- **Serverless-sane concurrency**: `connectionLimit` defaults to 3, overridable with
  `MYSQL_POOL_LIMIT` (or the older `MYSQL_URL_POOL_SIZE`) (1–50); `maxIdle: 1` and
  `idleTimeout: 30_000` so idle sockets close client-side well before the server's 90 s `wait_timeout`; `waitForConnections: true` with `queueLimit: 0`; `enableKeepAlive:
  true`; `connectTimeout: 10_000`.
- **`multipleStatements: false`, `namedPlaceholders: false`** — the bridge never runs more than one
  statement per call, and `src/lib/db.ts` already rewrites `:named` placeholders to positional `?`
  (plus an ordered value array) via the existing `toPositional()` before either transport is
  reached, so mysql2's own named-placeholder rewriting is never needed and is left off.

## Retry semantics

This app's bridge path (`src/lib/db.ts`) makes a single attempt per call, with no retry — that is
unchanged. The direct transport adds its own small, bounded retry, re-expressed for mysql2's error
codes (`isDirectConnectFailure` / `isDirectTransientReadError`, `src/lib/mysql-direct.ts`):

- **A WRITE (`execute()`) is retried only when the connection was *never opened*** —
  `ECONNREFUSED`, `ENOTFOUND`, `EAI_AGAIN`, `EHOSTUNREACH`, `ENETUNREACH` — up to 2 attempts in all.
  Nothing was ever sent to the server, so re-sending cannot double-apply it.
- **A READ (`query()`) retries a broader set** — everything above, plus
  `PROTOCOL_CONNECTION_LOST`, `ECONNRESET`, `ETIMEDOUT`, `EPIPE`, and mysql2's own
  `ER_GET_CONNECTION_TIMEOUT` — up to 3 attempts in all, with a short backoff between attempts.
- **`ETIMEDOUT` is deliberately *not* in the write-safe set**, even though `mysql2` happens to use
  that exact code for its *own* connect-timeout — which, in that one specific case, really would
  mean "never sent". The same code can also appear on an already-open connection whose socket later
  hung for an unrelated reason, and an error object alone cannot tell the two apart. When in doubt,
  never retry a write.
- Lock conflicts (1213 deadlock / 1205 lock-wait-timeout) are not specially retried by this app's
  `src/lib/db.ts` on either transport — it has no lock-retry wrapper today, on the bridge path or
  this one.

## What this does *not* change

- `src/lib/db-guard.ts`'s existing bridge-related exports (`PRODUCTION_DATABASES`,
  `PRODUCTION_BRIDGE_HOST`, `DEV_BRIDGE_SEGMENT`, `isProductionRuntime`, `bridgeUrlProblem`,
  `databaseProblem`, `assertSafeBridgeUrl`) are all untouched — same signatures, same behaviour.
  `src/lib/db-guard.ts` stays code-identical with SwiftboxAdmin's `lib/db-guard.ts` and the
  website's copy — change all three together.

## Env vars

| Variable | Default | Purpose |
|---|---|---|
| `MYSQL_URL` | unset | `mysql://user:pass@host:port/db`. Unset = bridge transport (unchanged). |
| `MYSQL_URL_ALLOW_STAGING` | unset | `1` to allow a non-production host to use any database name, including one named like production. Never unlocks the production host itself or a literal production database name for a test process. |
| `MYSQL_SESSION_SQL_MODE` | unset | If set (even to `""`), runs `SET ... sql_mode = '<value>'` on every new connection. Unset leaves the server's own default in force. |
| `MYSQL_POOL_LIMIT` / `MYSQL_URL_POOL_SIZE` | `3` | Pool `connectionLimit`, 1–50. `MYSQL_POOL_LIMIT` wins when both are valid. Out-of-range or non-numeric falls back to the default. |

## Tests

`npx tsx scripts/test-mysql8-direct.ts` (re-runs itself with `--conditions=react-server`, which
`src/lib/mysql-direct.ts` needs) — no real database, no network: the bridge path is stubbed via
`fetch`; the direct path is stubbed via `src/lib/mysql-direct.ts`'s own test seam
(`__setDirectPoolFactoryForTests`), which replaces the pool factory with a lightweight fake object
before `mysql2` is ever imported. Covers: every guard rule in `src/lib/db-guard.ts` (as pure
function calls, no I/O at all); the pure return-shape helpers in `src/lib/mysql-direct.ts`
(`normalizeDirectCell`, `directTypeCast`, `buildSessionSetupSql`, `directConnectionLimit`,
`isDirectConnectFailure`, `isDirectTransientReadError`); and, through `src/lib/db.ts`'s real
`query()`/`execute()`, routing, `:named`-placeholder rewriting on the direct path, pool singleton
reuse and pool replacement on a URL change, retry behaviour for both transports, and the fallback
to the bridge when `MYSQL_URL` is unset.

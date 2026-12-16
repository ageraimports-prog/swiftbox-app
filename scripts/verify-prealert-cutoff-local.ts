/**
 * The pre-alert cutoff (Brent, 2026-12-16) — the REAL server code of this app over a
 * THROWAWAY local MySQL / MariaDB. Nothing leaves this machine: the bridge is a fetch
 * shim (an RFC 2606 `.invalid` URL, which src/lib/db.ts treats as a fake bridge) that
 * runs each statement on the local server. The script creates its own tables in the
 * database you name (must contain "test" or "scratch") and drops nothing else.
 *
 *   npm i --no-save mysql2@3
 *   MYSQL_SOCKET=/path/to/sock (or MYSQL_PORT=3306) MYSQL_DB=swiftbox_test \
 *     npx tsx --conditions=react-server scripts/verify-prealert-cutoff-local.ts
 *
 * Every package status, the rule: a customer may pre-alert (pick form, list, count,
 * the manual form, edit) up to customs clearance; never once the shipment is cleared,
 * the package or its shipment is invoiced, or it is out for delivery / delivered.
 */
process.env.BRIDGE_URL = "https://local-mysql.invalid/api-bridge-dev/bridge.php";
process.env.BRIDGE_SECRET = "verify-prealert-cutoff-local-only";

type Conn = {
  query: (sql: string, params?: unknown[]) => Promise<[unknown, unknown]>;
  end: () => Promise<void>;
};

let passes = 0;
let fails = 0;
function ok(label: string, cond: boolean, detail?: unknown) {
  if (cond) {
    passes++;
    console.log(`  ✓ ${label}`);
  } else {
    fails++;
    console.log(`  ✗ ${label}${detail === undefined ? "" : ` — ${JSON.stringify(detail)}`}`);
  }
}

const SCHEMA = `
DROP TABLE IF EXISTS users, mod_packages, mod_shipment, swiftbox_shipment_clearance, swiftbox_invoices,
  swiftbox_invoice_packages, mod_prealert, swiftbox_prealerts, swiftbox_prealert_files, swiftbox_audit_log;
CREATE TABLE users (id INT PRIMARY KEY, ac VARCHAR(10), type VARCHAR(20), email VARCHAR(100), fname VARCHAR(50), lname VARCHAR(50)) DEFAULT CHARSET=utf8;
CREATE TABLE mod_packages (pk_id INT PRIMARY KEY, user_id INT, wr VARCHAR(20), tracking VARCHAR(100), commodities VARCHAR(255),
  shipper VARCHAR(100), weight INT, actual_weight DECIMAL(10,2), date DATE, airdrop_package_id VARCHAR(40), status INT DEFAULT 0,
  pcs INT DEFAULT 1, pk_type INT DEFAULT 1, invoice_total DECIMAL(10,2) DEFAULT 0, archived_at TIMESTAMP NULL DEFAULT NULL) ENGINE=MyISAM DEFAULT CHARSET=latin1;
CREATE TABLE mod_shipment (ship_id INT AUTO_INCREMENT PRIMARY KEY, ship_no VARCHAR(20), package_id INT, ship_status INT, ship_value FLOAT DEFAULT 0) ENGINE=MyISAM DEFAULT CHARSET=latin1;
CREATE TABLE swiftbox_shipment_clearance (ship_no VARCHAR(30) PRIMARY KEY) DEFAULT CHARSET=utf8;
CREATE TABLE swiftbox_invoices (invoice_id INT AUTO_INCREMENT PRIMARY KEY, invoice_no VARCHAR(20), ship_no VARCHAR(30), lifecycle VARCHAR(10)) DEFAULT CHARSET=latin1;
CREATE TABLE swiftbox_invoice_packages (invoice_id INT, pk_id INT, UNIQUE KEY (pk_id)) DEFAULT CHARSET=utf8;
CREATE TABLE mod_prealert (prealert_id INT AUTO_INCREMENT PRIMARY KEY, user_id INT, tracking_number VARCHAR(50), value VARCHAR(10)) DEFAULT CHARSET=latin1;
CREATE TABLE swiftbox_prealerts (prealert_id INT AUTO_INCREMENT PRIMARY KEY, user_id INT, account_no VARCHAR(10), store_name VARCHAR(100),
  tracking_number VARCHAR(100), description TEXT, item_count INT, invoice_value_usd DECIMAL(10,2), freight_type VARCHAR(10),
  notes TEXT, status VARCHAR(20) DEFAULT 'pending', created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP NULL DEFAULT NULL) DEFAULT CHARSET=utf8;
CREATE TABLE swiftbox_prealert_files (id INT AUTO_INCREMENT PRIMARY KEY, prealert_id INT, user_id INT) DEFAULT CHARSET=utf8;
CREATE TABLE swiftbox_audit_log (id INT AUTO_INCREMENT PRIMARY KEY, entity_type VARCHAR(40), entity_id VARCHAR(64), action VARCHAR(60),
  from_value VARCHAR(255), to_value VARCHAR(255), actor VARCHAR(150), logged_at DATETIME, note VARCHAR(255)) DEFAULT CHARSET=utf8;
`;

/** Every status the rule must answer; [pk_id, tracking, label, allowed?, setup SQL]. */
const U = 501;
type Case = { pk: number; tracking: string; label: string; allowed: boolean; sql: string[] };
const CASES: Case[] = [
  { pk: 1, tracking: "TBA100000000001", label: "received in Miami (no shipment line)", allowed: true, sql: [] },
  { pk: 2, tracking: "TBA100000000002", label: "manifested, line at raw 1", allowed: true, sql: [`INSERT INTO mod_shipment (ship_no, package_id, ship_status) VALUES ('S-OPEN-1', 2, 1)`, `UPDATE mod_packages SET status = 1 WHERE pk_id = 2`] },
  { pk: 3, tracking: "9338311083900000027591", label: "IN TRANSIT on an air shipment (raw 2) — the WR2924 shape", allowed: true, sql: [`INSERT INTO mod_shipment (ship_no, package_id, ship_status) VALUES ('S-AIR-2', 3, 2)`, `UPDATE mod_packages SET status = 1 WHERE pk_id = 3`] },
  { pk: 4, tracking: "TBA100000000004", label: "landed / Awaiting Clearance, worksheet OPEN (raw 3, no clearance, no invoice)", allowed: true, sql: [`INSERT INTO mod_shipment (ship_no, package_id, ship_status) VALUES ('S-LANDED-3', 4, 3)`, `UPDATE mod_packages SET status = 1 WHERE pk_id = 4`] },
  { pk: 5, tracking: "TBA100000000005", label: "shipment CLEARED", allowed: false, sql: [`INSERT INTO mod_shipment (ship_no, package_id, ship_status) VALUES ('S-CLEARED', 5, 3)`, `INSERT INTO swiftbox_shipment_clearance VALUES ('S-CLEARED')`] },
  { pk: 6, tracking: "TBA100000000006", label: "package on an invoice (draft)", allowed: false, sql: [`INSERT INTO mod_shipment (ship_no, package_id, ship_status) VALUES ('S-INV-PKG', 6, 3)`, `INSERT INTO swiftbox_invoices (invoice_id, invoice_no, ship_no, lifecycle) VALUES (906, 'INV-T6', NULL, 'draft')`, `INSERT INTO swiftbox_invoice_packages VALUES (906, 6)`] },
  { pk: 7, tracking: "TBA100000000007", label: "its shipment is invoiced (invoice header names the ship_no)", allowed: false, sql: [`INSERT INTO mod_shipment (ship_no, package_id, ship_status) VALUES ('S-INV-SHIP', 7, 3)`, `INSERT INTO swiftbox_invoices (invoice_id, invoice_no, ship_no, lifecycle) VALUES (907, 'INV-T7', 'S-INV-SHIP', 'issued')`] },
  { pk: 8, tracking: "TBA100000000008", label: "OUT FOR DELIVERY (raw 4) on a legacy shipment with no clearance row", allowed: false, sql: [`INSERT INTO mod_shipment (ship_no, package_id, ship_status) VALUES ('S-OFD', 8, 4)`] },
  { pk: 9, tracking: "TBA100000000009", label: "DELIVERED (raw 5)", allowed: false, sql: [`INSERT INTO mod_shipment (ship_no, package_id, ship_status) VALUES ('S-DEL', 9, 5)`] },
  { pk: 10, tracking: "TBA100000000010", label: "cancelled by the office", allowed: false, sql: [`INSERT INTO swiftbox_audit_log (entity_type, entity_id, action) VALUES ('package', '10', 'package_cancelled')`] },
  { pk: 11, tracking: "TBA100000000011", label: "missed flight: ghost line on a CLEARED shipment, back in Miami", allowed: true, sql: [`INSERT INTO mod_shipment (ship_no, package_id, ship_status) VALUES ('S-CLEARED', -11, 3)`] },
  { pk: 12, tracking: "TBA100000000012", label: "archived dead record (never manifested)", allowed: false, sql: [`UPDATE mod_packages SET archived_at = NOW() WHERE pk_id = 12`] },
  { pk: 13, tracking: "TBA100000000013", label: "cancel undone (newest row is the undo)", allowed: true, sql: [`INSERT INTO swiftbox_audit_log (entity_type, entity_id, action) VALUES ('package', '13', 'package_cancelled'), ('package', '13', 'package_cancel_undo')`] },
];

(async () => {
  // mysql2 is NOT a dependency of this app (npm i --no-save mysql2@3 to run this script);
  // a computed specifier so the production type check never looks for it.
  const MYSQL2 = "mysql2/promise";
  const mysql = (await import(MYSQL2)) as { createConnection: (o: Record<string, unknown>) => Promise<Conn> };
  const dbName = process.env.MYSQL_DB ?? "swiftbox_test";
  if (!/test|scratch/i.test(dbName)) throw new Error(`MYSQL_DB must be a throwaway database (name containing "test"), not ${dbName}`);
  const conn = await mysql.createConnection({
    ...(process.env.MYSQL_SOCKET ? { socketPath: process.env.MYSQL_SOCKET } : { host: "127.0.0.1", port: Number(process.env.MYSQL_PORT ?? 3306) }),
    user: process.env.MYSQL_USER ?? "root",
    password: process.env.MYSQL_PASSWORD ?? "",
    database: dbName,
    multipleStatements: true,
    dateStrings: true,
  });
  await conn.query("SET SESSION sql_mode = 'NO_ENGINE_SUBSTITUTION'"); // live is not strict
  globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as { sql: string; params: unknown[] };
    try {
      const [res] = await conn.query(body.sql, body.params ?? []);
      const out = Array.isArray(res)
        ? { rows: res }
        : { rows: [], affectedRows: (res as { affectedRows: number }).affectedRows, insertId: (res as { insertId: number }).insertId };
      return new Response(JSON.stringify(out), { status: 200, headers: { "Content-Type": "application/json" } });
    } catch (e) {
      return new Response(`query failed: ${e instanceof Error ? e.message : String(e)}`, { status: 500 });
    }
  }) as typeof fetch;

  await conn.query(SCHEMA);
  await conn.query(`INSERT INTO users VALUES (${U}, '1317', 'member', 'cutoff-test@example.invalid', 'Test', 'Customer'), (502, '0002', 'member', 'other@example.invalid', 'Other', 'Customer')`);
  for (const c of CASES) {
    await conn.query(
      `INSERT INTO mod_packages (pk_id, user_id, wr, tracking, commodities, shipper, weight, actual_weight, date, airdrop_package_id)
       VALUES (?, ?, ?, ?, 'CLOTHING', 'AMAZON', 2, 1.4, '2026-12-15', 'adp-${c.pk}')`,
      [c.pk, U, `WR${2900 + c.pk}`, c.tracking]
    );
    for (const s of c.sql) await conn.query(s);
  }

  const { loadPickState, listPackagesNeedingPrealert, countPackagesNeedingPrealert, submitPickedPrealert } = await import("../src/lib/prealert-pick-server");
  const { linkedPackagesFor, loadOwnPrealert } = await import("../src/lib/prealert-edit-server");
  const { customsSet, LOCKED_MESSAGE } = await import("../src/lib/prealert-edit-core");
  const { CLOSED_MESSAGE } = await import("../src/lib/prealert-pick");
  const session = { id: U, ac: "1317", name: "Test Customer", email: "cutoff-test@example.invalid" };

  console.log("\n[1] the shared cutoff, every status (pick page state)");
  for (const c of CASES) {
    const st = await loadPickState(U, c.pk);
    ok(`${c.allowed ? "ALLOWED" : "refused"} — ${c.label}`, (st.state === "open") === c.allowed, st.state);
  }

  console.log("\n[2] the list and the count show exactly the allowed ones");
  const list = (await listPackagesNeedingPrealert(U)).map((p) => p.pkId).sort((a, b) => a - b);
  const want = CASES.filter((c) => c.allowed).map((c) => c.pk).sort((a, b) => a - b);
  ok("list = allowed packages", JSON.stringify(list) === JSON.stringify(want), { list, want });
  ok("count = allowed packages", (await countPackagesNeedingPrealert(U)) === want.length);

  console.log("\n[3] submit (the real INSERT … SELECT) — allowed saves, refused writes nothing");
  for (const c of CASES) {
    const r = await submitPickedPrealert(session, c.pk, { description: "Shirts", valueUsd: 40 });
    ok(`${c.allowed ? "saved" : "closed"} — ${c.label}`, r.status === (c.allowed ? "saved" : "closed"), r);
  }
  const [rows] = (await conn.query("SELECT tracking_number, invoice_value_usd FROM swiftbox_prealerts ORDER BY prealert_id")) as [Array<{ tracking_number: string; invoice_value_usd: string }>, unknown];
  ok("one pre-alert per allowed package, none for refused", rows.length === want.length, rows.map((r) => r.tracking_number));
  ok("WR2924-shape tracking saved with the customer's value", rows.some((r) => r.tracking_number === "9338311083900000027591" && Number(r.invoice_value_usd) === 40));
  const again = await submitPickedPrealert(session, 3, { description: "Shirts", valueUsd: 40 });
  ok("a second submit on the in-transit package answers 'already', no duplicate", again.status === "already");
  ok("another customer's package is closed to this one", (await loadPickState(502, 3)).state === "closed");

  console.log("\n[4] manual form + edit lock read the SAME rule");
  for (const c of CASES.filter((x) => !x.label.startsWith("cancel") && !x.label.startsWith("archived"))) {
    const links = await linkedPackagesFor(U, c.tracking);
    const refused = links.length > 0 && links.every(customsSet);
    ok(`manual form ${c.allowed ? "accepts" : "refuses"} — ${c.label}`, refused === !c.allowed, links);
  }
  const [[pa]] = (await conn.query("SELECT prealert_id FROM swiftbox_prealerts WHERE tracking_number = '9338311083900000027591'")) as [Array<{ prealert_id: number }>, unknown];
  const own = await loadOwnPrealert(session, pa.prealert_id);
  ok("the in-transit pre-alert is editable (not locked)", own != null && own.locked === false, own?.locked);
  await conn.query("INSERT INTO swiftbox_shipment_clearance VALUES ('S-AIR-2')");
  const ownAfter = await loadOwnPrealert(session, pa.prealert_id);
  ok("once its shipment is cleared the pre-alert locks", ownAfter?.locked === true);
  ok("…and the package is closed to a new pre-alert", (await loadPickState(U, 3)).state !== "open");

  console.log("\n[5] the customer messages never name a status, place or customs");
  for (const m of [CLOSED_MESSAGE, LOCKED_MESSAGE]) ok(`"${m}"`, !/customs|transit|miami|warehouse|flight|trinidad|shipment|clear/i.test(m) && /609-3000/.test(m));

  await conn.query("DROP TABLE IF EXISTS users, mod_packages, mod_shipment, swiftbox_shipment_clearance, swiftbox_invoices, swiftbox_invoice_packages, mod_prealert, swiftbox_prealerts, swiftbox_prealert_files, swiftbox_audit_log");
  await conn.end();
  console.log(`\n${fails ? "FAILED" : "ALL PASS"} — ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

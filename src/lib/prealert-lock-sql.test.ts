import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { packageClearedSql, packageInvoicedSql, prealertLockedSql, prealertMatchedSql } from "./prealert-lock-sql";
import { prealertTrackingMatchSql } from "./tracking";

const read = (p: string) => readFileSync(join(__dirname, p), "utf8").replace(/\r\n/g, "\n");

describe("prealert-lock-sql — the customer's lock (cleared OR invoiced)", () => {
  it("cleared = the package's shipment has a clearance row", () => {
    expect(packageClearedSql("pk")).toMatch(/swiftbox_shipment_clearance lcc ON lcc\.ship_no = lcs\.ship_no/);
    expect(packageClearedSql("pk")).toMatch(/lcs\.package_id = pk\.pk_id/);
  });

  it("invoiced = the package, its ship_no, or another package of its ship_no, always joined to the invoice header", () => {
    const sql = packageInvoicedSql("pk");
    expect(sql).toMatch(/lip\.pk_id = pk\.pk_id/);
    expect(sql).toMatch(/li2\.ship_no = lis\.ship_no/);
    expect(sql).toMatch(/lip2\.pk_id = lis3\.package_id/);
    expect((sql.match(/JOIN swiftbox_invoices/g) ?? []).length).toBe(3);
  });

  it("the link is the usual one: same user_id, same parcel (tracking.ts)", () => {
    expect(prealertLockedSql("sp")).toMatch(/llp\.user_id = sp\.user_id/);
    expect(prealertLockedSql("sp")).toContain(prealertTrackingMatchSql("sp.tracking_number", "llp.tracking"));
    expect(prealertMatchedSql("sp")).toMatch(/lmp\.user_id = sp\.user_id/);
    expect(prealertMatchedSql("sp")).toContain(prealertTrackingMatchSql("sp.tracking_number", "lmp.tracking"));
  });

  it("refuses an unsafe alias", () => {
    expect(() => prealertLockedSql("sp; DROP")).toThrow();
    expect(() => packageInvoicedSql("1x")).toThrow();
  });
});

describe("customer pre-alert edit — wiring", () => {
  const server = read("prealert-edit-server.ts");
  const route = read("../app/api/prealerts/[id]/route.ts");

  it("every query on swiftbox_prealerts / swiftbox_prealert_files is scoped to the session's user", () => {
    const stmts = server.match(/`(?:SELECT|UPDATE|DELETE)[\s\S]*?`/g) ?? [];
    const own = stmts.filter((q) => /FROM swiftbox_prealerts|UPDATE swiftbox_prealerts|swiftbox_prealert_files WHERE/.test(q));
    expect(own.length).toBeGreaterThanOrEqual(4);
    for (const q of own) expect(q).toMatch(/user_id = :userId/);
  });

  it("writes are single-row, conditional and re-check the lock", () => {
    expect(server).toMatch(/UPDATE swiftbox_prealerts SET[\s\S]*?AND NOT \$\{LOCK_GUARD\}\s*\n\s*LIMIT 1/);
    expect(server).toMatch(/DELETE FROM swiftbox_prealerts[\s\S]*?AND NOT \$\{LOCK_GUARD\}\s*\n\s*LIMIT 1/);
  });

  it("never writes status or notes", () => {
    expect(server).not.toMatch(/SET[^`]*\b(status|notes)\s*=/);
  });

  it("the route answers 401 signed out on every method", () => {
    expect((route.match(/status: 401/g) ?? []).length).toBe(3);
  });

  it("customer audit rows use the shared vocabulary", () => {
    expect(server).toMatch(/CUSTOMER_EDIT_ACTION/);
    expect(server).toMatch(/CUSTOMER_CANCEL_ACTION/);
    expect(server).toMatch(/entity_type, entity_id, action, from_value, to_value, actor, logged_at, note/);
  });

  it("the invoice upload is under the same lock", () => {
    const files = read("prealert-file-server.ts");
    expect(files).toContain('${prealertLockedSql("sp")} AS locked');
    expect(files).toMatch(/Number\(own\.locked\) === 1\) return \{ ok: false, status: 409, error: LOCKED_MESSAGE \}/);
  });
});

describe("THE pre-alert cutoff (Brent, 2026-12-16) — open until customs are done", () => {
  it("closed = cleared OR invoiced; cleared includes a live line out for delivery / delivered", async () => {
    const { packageCustomsClosedSql } = await import("./prealert-lock-sql");
    const sql = packageCustomsClosedSql("p");
    expect(sql).toContain(packageClearedSql("p"));
    expect(sql).toContain(packageInvoicedSql("p"));
    expect(packageClearedSql("p")).toMatch(/lcd\.package_id = p\.pk_id AND lcd\.ship_status >= 4/);
    // A shipment line alone (raw 1–3, in transit, landed, open worksheet) never closes it.
    expect(sql).not.toMatch(/ship_status\s*(>=|>)\s*[0-3]\b/);
  });

  it("the edit lock reads the same function", async () => {
    const { packageCustomsClosedSql } = await import("./prealert-lock-sql");
    expect(prealertLockedSql("sp")).toContain(packageCustomsClosedSql("llp"));
  });

  it("the pick rule: no 'not on a shipment' test any more, NOT closed, not cancelled, not pre-alerted", async () => {
    const { pickablePrealertSql, hasPrealertSql } = await import("./prealert-needs");
    const { packageCustomsClosedSql } = await import("./prealert-lock-sql");
    const sql = pickablePrealertSql("p");
    expect(sql).toContain(`NOT ${packageCustomsClosedSql("p")}`);
    expect(sql).toContain(`NOT ${hasPrealertSql("p")}`);
    expect(sql).toMatch(/package_cancelled/);
    expect(sql).not.toMatch(/p\.status = 0/);
    expect(sql).not.toMatch(/NOT EXISTS \(SELECT 1 FROM mod_shipment nms WHERE nms\.package_id = p\.pk_id\)/);
  });

  it("every pick path uses it: list, count, page state and the INSERT … SELECT", () => {
    const server = read("prealert-pick-server.ts");
    expect(server).not.toMatch(/needsPrealertSql/);
    expect((server.match(/pickablePrealertSql\("p"\)/g) ?? []).length).toBeGreaterThanOrEqual(4);
    expect(server).toMatch(/INSERT INTO swiftbox_prealerts[\s\S]*?AND \$\{pickablePrealertSql\("p"\)\}/);
  });

  it("the manual form refuses a parcel whose every package is closed (customsSet)", () => {
    const route = read("../app/api/prealerts/route.ts");
    expect(route).toMatch(/links\.length > 0 && links\.every\(customsSet\)/);
    expect(route).toMatch(/CLOSED_MESSAGE/);
  });

  it("the blocked messages say nothing about status, place, flights or customs", async () => {
    const { CLOSED_MESSAGE } = await import("./prealert-pick");
    const { LOCKED_MESSAGE } = await import("./prealert-edit-core");
    for (const m of [CLOSED_MESSAGE, LOCKED_MESSAGE]) {
      expect(m).toMatch(/\(868\) 609-3000/);
      expect(m).not.toMatch(/customs|transit|miami|warehouse|flight|trinidad|shipment|clear/i);
    }
    expect(CLOSED_MESSAGE).toBe("This package can't be pre-alerted anymore. WhatsApp us on (868) 609-3000 and we'll help.");
  });
});

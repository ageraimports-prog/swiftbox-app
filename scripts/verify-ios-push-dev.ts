/**
 * iPhone push token store against the DEVELOPMENT database (admin migration 123 on
 * swiftbox_dev). DEV ONLY: src/lib/db.ts refuses anything else. Writes only
 * swiftbox_apns_tokens rows with throwaway tokens, and deletes them again.
 *
 *   npx tsx --conditions=react-server --env-file=.env.local scripts/verify-ios-push-dev.ts
 */
import { strict as assert } from "node:assert";
import { randomBytes } from "node:crypto";
import { execute, query } from "../src/lib/db";
import { deleteIosToken, iosPushReady, iosTokenEnabled, saveIosToken } from "../src/lib/ios-push";

(async () => {
  const [{ d }] = await query<{ d: string }>("SELECT DATABASE() AS d");
  assert.equal(d, "swiftbox_dev");
  // Two ordinary dev customers — never the Play demo (#0364) or the test account (#0391).
  const users = await query<{ id: number }>(
    "SELECT id FROM users WHERE ac NOT IN ('0364','0391') AND email <> 'demo@swiftboxtt.com' ORDER BY id LIMIT 2"
  );
  assert.equal(users.length, 2);
  const [a, b] = users.map((u) => Number(u.id));
  const before = Number((await query<{ n: number }>("SELECT COUNT(*) AS n FROM swiftbox_apns_tokens"))[0].n);
  const t1 = randomBytes(32).toString("hex");
  const t2 = randomBytes(32).toString("hex");
  let checks = 0;
  const ok = (c: boolean, m: string) => {
    assert.ok(c, m);
    checks++;
    console.log("  ok", m);
  };
  try {
    ok(await iosPushReady(), "table ready on dev");
    ok((await saveIosToken(a, t1, "production")).ready, "save for A");
    ok(await iosTokenEnabled(a, t1), "A enabled");
    ok(!(await iosTokenEnabled(b, t1)), "B not enabled for A's token");
    await saveIosToken(a, t1, "production");
    ok(Number((await query<{ n: number }>("SELECT COUNT(*) AS n FROM swiftbox_apns_tokens WHERE token = :t", { t: t1 }))[0].n) === 1, "saving twice keeps one row");
    // Apple said 410: the admin disables it; the phone registering again revives it.
    await execute("UPDATE swiftbox_apns_tokens SET disabled_at = UTC_TIMESTAMP(), disabled_reason = 'Unregistered' WHERE token = :t", { t: t1 });
    ok(!(await iosTokenEnabled(a, t1)), "disabled token is not enabled");
    await saveIosToken(a, t1, "production");
    ok(await iosTokenEnabled(a, t1), "re-register clears disabled_at");
    // Same phone, another customer turns it on: the row moves to them.
    await saveIosToken(b, t1, "production");
    ok(await iosTokenEnabled(b, t1) && !(await iosTokenEnabled(a, t1)), "token moves to the customer who enabled last");
    // Delete is scoped: A cannot delete B's row.
    await deleteIosToken(a, t1);
    ok(await iosTokenEnabled(b, t1), "A's delete leaves B's row");
    await deleteIosToken(b, t1);
    ok(!(await iosTokenEnabled(b, t1)), "B's delete removes it");
    await saveIosToken(a, t2, "sandbox");
    const row = (await query<{ environment: string; platform: string; created_at: string | null }>(
      "SELECT environment, platform, created_at FROM swiftbox_apns_tokens WHERE token = :t", { t: t2 }
    ))[0];
    ok(row.environment === "sandbox" && row.platform === "ios" && !!row.created_at, "environment/platform/created_at stored");
  } finally {
    await execute("DELETE FROM swiftbox_apns_tokens WHERE token IN (:t1, :t2)", { t1, t2 });
  }
  const after = Number((await query<{ n: number }>("SELECT COUNT(*) AS n FROM swiftbox_apns_tokens"))[0].n);
  assert.equal(after, before, "row count restored");
  console.log(`verify-ios-push-dev: ${checks} checks passed, rows restored (${after})`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

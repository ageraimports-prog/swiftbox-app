import "server-only";
import { execute, query } from "./db";
import { APNS_TOKEN_TABLE, isMissingApnsTable, type ApnsEnvironment } from "./ios-push-core";

/**
 * The customer's iPhone push tokens (admin migration 123, `swiftbox_apns_tokens`).
 * Every write is scoped to the signed-in customer. Before 123 runs on live every
 * call answers "not ready" and writes nothing — customers see no error and the
 * iPhone controls stay hidden.
 */

export type TokenStoreResult = { ready: boolean };

/** Is the table there? (Cheap: an empty LIMIT 0 read.) */
export async function iosPushReady(): Promise<boolean> {
  try {
    await query(`SELECT id FROM ${APNS_TOKEN_TABLE} LIMIT 0`);
    return true;
  } catch (e) {
    if (isMissingApnsTable(e)) return false;
    throw e;
  }
}

/**
 * Store (or re-claim) a device token for this customer. One row per token
 * (UNIQUE), so a phone that changes hands moves to the customer who turned it on
 * last, and a token Apple once refused is live again once the phone re-registers.
 */
export async function saveIosToken(
  userId: number,
  token: string,
  environment: ApnsEnvironment
): Promise<TokenStoreResult> {
  try {
    await execute(
      `INSERT INTO ${APNS_TOKEN_TABLE} (user_id, token, platform, environment, created_at, last_seen_at)
       VALUES (:userId, :token, 'ios', :env, UTC_TIMESTAMP(), UTC_TIMESTAMP())
       ON DUPLICATE KEY UPDATE user_id = VALUES(user_id), environment = VALUES(environment),
         last_seen_at = UTC_TIMESTAMP(), disabled_at = NULL, disabled_reason = NULL`,
      { userId, token, env: environment }
    );
    return { ready: true };
  } catch (e) {
    if (isMissingApnsTable(e)) return { ready: false };
    throw e;
  }
}

/** Delete this device's token — only ever the customer's own row. */
export async function deleteIosToken(userId: number, token: string): Promise<TokenStoreResult> {
  try {
    await execute(`DELETE FROM ${APNS_TOKEN_TABLE} WHERE token = :token AND user_id = :userId`, {
      token,
      userId,
    });
    return { ready: true };
  } catch (e) {
    if (isMissingApnsTable(e)) return { ready: false };
    throw e;
  }
}

/** Is this device's token live for this customer? */
export async function iosTokenEnabled(userId: number, token: string): Promise<boolean> {
  try {
    const rows = await query<{ id: number }>(
      `SELECT id FROM ${APNS_TOKEN_TABLE} WHERE token = :token AND user_id = :userId AND disabled_at IS NULL LIMIT 1`,
      { token, userId }
    );
    return rows.length > 0;
  } catch (e) {
    if (isMissingApnsTable(e)) return false;
    throw e;
  }
}

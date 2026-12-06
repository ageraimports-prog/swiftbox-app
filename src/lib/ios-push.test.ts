import { beforeEach, describe, expect, it, vi } from "vitest";

/** The token store over a fake bridge: SQL shape, scoping, and "before 123" quietness. */
vi.mock("server-only", () => ({}));
const db = vi.hoisted(() => ({ query: vi.fn(), execute: vi.fn() }));
vi.mock("./db", () => db);

import { deleteIosToken, iosPushReady, iosTokenEnabled, saveIosToken } from "./ios-push";

const TOKEN = "b".repeat(64);
const missing = () => new Error("Bridge error: Table 'swiftbox_new_live_track.swiftbox_apns_tokens' doesn't exist");

beforeEach(() => {
  db.query.mockReset();
  db.execute.mockReset();
});

describe("ios-push token store", () => {
  it("save is one upsert that re-claims and re-enables the token for this customer", async () => {
    db.execute.mockResolvedValue({ affectedRows: 1, insertId: 1 });
    await expect(saveIosToken(7, TOKEN, "production")).resolves.toEqual({ ready: true });
    const [sql, params] = db.execute.mock.calls[0];
    expect(sql).toMatch(/INSERT INTO swiftbox_apns_tokens/);
    expect(sql).toMatch(/ON DUPLICATE KEY UPDATE user_id = VALUES\(user_id\)/);
    expect(sql).toMatch(/disabled_at = NULL/);
    expect(params).toEqual({ userId: 7, token: TOKEN, env: "production" });
  });

  it("delete is scoped to the customer", async () => {
    db.execute.mockResolvedValue({ affectedRows: 1, insertId: 0 });
    await deleteIosToken(7, TOKEN);
    const [sql, params] = db.execute.mock.calls[0];
    expect(sql).toMatch(/DELETE FROM swiftbox_apns_tokens WHERE token = :token AND user_id = :userId/);
    expect(params).toEqual({ token: TOKEN, userId: 7 });
  });

  it("before migration 123: nothing throws, nothing is stored", async () => {
    db.execute.mockRejectedValue(missing());
    db.query.mockRejectedValue(missing());
    await expect(saveIosToken(7, TOKEN, "production")).resolves.toEqual({ ready: false });
    await expect(deleteIosToken(7, TOKEN)).resolves.toEqual({ ready: false });
    await expect(iosTokenEnabled(7, TOKEN)).resolves.toBe(false);
    await expect(iosPushReady()).resolves.toBe(false);
  });

  it("any other database error is not hidden", async () => {
    db.execute.mockRejectedValue(new Error("Bridge HTTP 500"));
    await expect(saveIosToken(7, TOKEN, "production")).rejects.toThrow("Bridge HTTP 500");
  });

  it("enabled = a live row for this customer", async () => {
    db.query.mockResolvedValueOnce([{ id: 3 }]).mockResolvedValueOnce([]);
    await expect(iosTokenEnabled(7, TOKEN)).resolves.toBe(true);
    await expect(iosTokenEnabled(8, TOKEN)).resolves.toBe(false);
    expect(db.query.mock.calls[0][0]).toMatch(/user_id = :userId AND disabled_at IS NULL/);
  });
});

// Test support (T-027 slice 2): one app on its own schema and the pairs that the unfriend tests look at.
import type { Pool } from "pg";
import { expect, vi } from "vitest";

import { buildApp } from "../app.js";
import type { Config } from "../config.js";
import { Delivery } from "../delivery.js";
import { RateLimiter } from "../limits.js";
import { idleMedia } from "../pair-lock-harness.js";
import type { Media } from "../rooms/media.js";
import { callPeople, type Person, type TestCall } from "../test-call-ends.js";
import { isolatedDatabase } from "../test-db.js";
import { seedPracticeCall } from "../test-practice-call.js";

export async function unfriendWorld(overrides: Partial<Config> = {}) {
  vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
  const events = vi.spyOn(Delivery.prototype, "event");
  const pushes = [vi.spyOn(Delivery.prototype, "standard"), vi.spyOn(Delivery.prototype, "voip")];
  const suite = await isolatedDatabase();
  await suite.pool.query("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
  const lines: string[] = [];
  // How a room is closed: a test may set it.
  const room: { close: Media["close"] } = { close: idleMedia.close };
  const config = { ...suite.config, CALL_RING_TIMEOUT_SECONDS: 60, ROOM_CLEANUP_ALERT_ATTEMPTS: 2, ...overrides };
  const media: Media = { ...idleMedia, close: (...args) => room.close(...args) };
  const app = buildApp({ config, pool: suite.pool, redisPrefix: suite.redisPrefix, media, log: (line) => { lines.push(line); } });
  await app.ready();
  const people = callPeople(app, suite.pool);
  const sql = async <T extends Record<string, unknown>>(text: string, args: unknown[] = []) =>
    (await suite.pool.query<T>(text, args)).rows;

  async function friends() {
    const [x, y] = [await people.person(), await people.person()];
    const id = await people.enabled(x, y);
    return { x, y, id };
  }
  const remove = (by: Person, id: string) => people.send("DELETE", `/v1/friendships/${id}`, by);
  // A call that is ringing has sent its push: nothing of its making holds the row any more.
  async function call(state: "ringing" | "accepted"): Promise<TestCall & { friendshipId: string }> {
    const made = await people.friendCall("ringing");
    await expect.poll(() => pushes[1]!.mock.calls.some(([account]) => account === made.callee.accountId),
      { timeout: 20_000 }).toBe(true);
    if (state === "accepted") {
      await people.action(made.callee, made.id, "accept");
      await expect.poll(() => sent(made.caller, "call.accepted").length).toBeGreaterThan(0);
    }
    return made as TestCall & { friendshipId: string };
  }
  async function practice(x: Person, y: Person) {
    return (await seedPracticeCall(suite.pool, x.accountId, y.accountId)).callId;
  }
  const sent = (to: Person, type?: string) => events.mock.calls
    .filter(([accounts, body]) => accounts.includes(to.accountId) && (!type || body.type === type)).map(([, body]) => body);
  // What the pair has stored.
  async function stored(id: string) {
    const [friendship] = await sql<{ removed: boolean }>("SELECT removed_at IS NOT NULL AS removed FROM friendships WHERE id = $1", [id]);
    const consents = await sql("SELECT 1 FROM consents WHERE friendship_id = $1", [id]);
    return { removed: friendship!.removed, consents: consents.length };
  }
  const callState = async (id: string) => (await sql<{ state: string }>("SELECT state FROM calls WHERE id = $1", [id]))[0]!.state;
  const cleanups = (id: string) => sql<{ attempts: number }>("SELECT attempts FROM room_cleanup WHERE call_id = $1", [id]);
  // Runs `act` while the database raises after `event`.
  async function failing(event: string, act: () => Promise<void>) {
    await suite.pool.query(`CREATE FUNCTION unfriend_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE 'unfriend'; END $$;
      CREATE TRIGGER unfriend_fail ${event} FOR EACH ROW EXECUTE FUNCTION unfriend_fail()`);
    try {
      await act();
    } finally {
      await suite.pool.query("DROP FUNCTION unfriend_fail() CASCADE");
    }
  }
  const close = async () => {
    await app.close();
    await suite.close();
    vi.restoreAllMocks();
  };
  return { suite, app, config, people, sql, lines, room, media, events, pushes, friends, remove, call, practice, sent,
    stored, callState, cleanups, failing, close };
}

export type UnfriendWorld = Awaited<ReturnType<typeof unfriendWorld>>;

// `value` of every row for which `on` happened while `act` ran, kept beside the row, which may be gone afterwards.
export async function logged(pool: Pool, on: string, value: string, act: () => Promise<void>) {
  try {
    await pool.query(`CREATE TABLE unfriend_log (what text);
      CREATE FUNCTION unfriend_note() RETURNS trigger LANGUAGE plpgsql
        AS $$ BEGIN INSERT INTO unfriend_log VALUES (${value}); RETURN NULL; END $$;
      CREATE TRIGGER unfriend_note AFTER ${on} EXECUTE FUNCTION unfriend_note()`);
    await act();
    return (await pool.query<{ what: string }>("SELECT what FROM unfriend_log")).rows.map((row) => row.what);
  } finally {
    await pool.query("DROP FUNCTION IF EXISTS unfriend_note() CASCADE; DROP TABLE IF EXISTS unfriend_log");
  }
}

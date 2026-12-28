// T-041 S5c3 (F-T-041-1201): a sign-in that ends while its token request waits, in the room probe or for the call row, gets
// no token, and no token expiry is stored. Where a missing room has to be made first, that step has already stored the
// caller's identity mapping (F-T-041-1461).
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "./app.js";
import { RateLimiter } from "./limits.js";
import { idleMedia } from "./pair-lock-harness.js";
import { callPeople, type TestCall } from "./test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const ENDS = {
  "is signed out": "DELETE FROM sessions WHERE account_id = $1",
  "runs out": "UPDATE sessions SET expires_at = clock_timestamp() WHERE account_id = $1",
};

describe.skipIf(skipDbTests)("T-041 S5c3 a token needs a sign-in that still holds (requires compose)", { timeout: 30_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  // What happens while LiveKit is asked about the room.
  let meanwhile: () => Promise<unknown> = async () => undefined;
  // The next look finds no room.
  let missing = false;
  const limit = vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();

  beforeAll(async () => {
    suite = await isolatedDatabase();
    const probe = async (callId: string) => {
      await meanwhile();
      if (missing) {
        missing = false;
        return null;
      }
      return (await suite.pool.query<{ nonce: string; sid: string }>(
        "SELECT room_nonce AS nonce, room_sid AS sid FROM calls WHERE id = $1", [callId])).rows[0]!;
    };
    app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: { ...idleMedia, probe } });
    people = callPeople(app, suite.pool);
  }, 20_000);
  afterAll(async () => { limit.mockRestore(); await app?.close(); await suite?.close(); }, 20_000);

  const token = (call: TestCall) => people.send("POST", `/v1/calls/${call.id}/token`, call.callee);
  const end = (call: TestCall, how: keyof typeof ENDS) => suite.pool.query(ENDS[how], [call.callee.accountId]);
  // No token and no expiry; `mapped` is the number of identity mappings stored for the caller of the request.
  async function refused(call: TestCall, reply: Awaited<ReturnType<typeof token>>, mapped = 0) {
    expect([reply.statusCode, reply.json()]).toEqual([401, { error: "unauthorized" }]);
    expect((await suite.pool.query("SELECT latest_token_exp_at AS exp FROM calls WHERE id = $1", [call.id])).rows)
      .toEqual([{ exp: null }]);
    expect((await suite.pool.query("SELECT 1 FROM call_participants WHERE call_id = $1 AND account_id = $2",
      [call.id, call.callee.accountId])).rowCount).toBe(mapped);
  }

  it("gives a token to a sign-in that holds", async () => {
    meanwhile = async () => undefined;
    expect((await token(await people.friendCall("accepted"))).statusCode).toBe(200);
  });

  it.each(Object.keys(ENDS) as Array<keyof typeof ENDS>)("gives no token when the sign-in %s while the room is looked up", async (how) => {
    const call = await people.friendCall("accepted");
    meanwhile = () => end(call, how);
    await refused(call, await token(call));
  });

  it.each(Object.keys(ENDS) as Array<keyof typeof ENDS>)("gives no token when the sign-in %s while the call row is waited for", async (how) => {
    const call = await people.friendCall("accepted");
    meanwhile = async () => undefined;
    const reply = await people.whileHeld((db) => db.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [call.id]),
      () => token(call), () => end(call, how));
    await refused(call, reply);
  });

  it.each(Object.keys(ENDS) as Array<keyof typeof ENDS>)("gives no token when the sign-in %s and the room has to be made first", async (how) => {
    const call = await people.friendCall("accepted");
    missing = true;
    meanwhile = () => end(call, how);
    await refused(call, await token(call), 1);
  });
});

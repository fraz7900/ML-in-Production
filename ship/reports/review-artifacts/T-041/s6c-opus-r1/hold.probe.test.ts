// F-T-041-2044 after S6c1a: what a block and a closing do while a yes waits in its INSERT for a call that never commits.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { RateLimiter } from "@src/limits.js";
import { isolatedDatabase } from "@src/test-db.js";
import { seedPracticeCall } from "@src/test-practice-call.js";

import { act, persons, server, statusOf, stored, timedStatus, transaction, waits, type Server, type Suite } from "./kit.js";

describe("a yes that waits", () => {
  let suite: Suite;
  let yes: Server;
  let on: Server;
  beforeAll(async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    suite = await isolatedDatabase();
    await suite.pool.query("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
    yes = server(suite, "yes");
    on = server(suite, "on");
  });
  afterAll(async () => { await yes?.close(); await on?.close(); await suite?.close(); vi.restoreAllMocks(); });
  const blocks = async (by: string) => (await suite.pool.query("SELECT 1 FROM blocks WHERE blocker = $1", [by])).rowCount;

  it("holds up a block of the two, a closing of the two and a closing by a third person", async () => {
    const [a, b, x, c, d] = await persons(suite, on, 5);
    const id = await stored(suite, a!, b!);
    const end = await transaction(suite.pool, (db) => seedPracticeCall(db as never, b!.accountId, x!.accountId));
    const close = await on.people.closing(a!);
    const third = await on.people.closing(c!);
    const saying = timedStatus(() => act(yes, b!, id, "accept"));
    await waits(suite, yes);
    const block = timedStatus(() => on.people.block(a!, b!));
    const thirdBlock = await timedStatus(() => on.people.block(d!, b!));
    const closing = timedStatus(close);
    await new Promise((done) => setTimeout(done, 300));
    const thirdClosing = timedStatus(third);
    const all = { saying: await saying, block: await block, blockStored: await blocks(a!.accountId), thirdBlock,
      closing: await closing, thirdClosing: await thirdClosing, request: await statusOf(suite, id) };
    await end("ROLLBACK");
    console.log("HOLD yes", JSON.stringify(all));
    expect(thirdBlock.statusCode).toBe(204);
  });

  // The same with what is on main already: a friend's ring that waits in its INSERT.
  it("a friend's ring that waits does the same today", async () => {
    const [a, b, x] = await persons(suite, on, 3);
    const friendshipId = await on.people.enabled(a!, b!);
    const end = await transaction(suite.pool, (db) => seedPracticeCall(db as never, b!.accountId, x!.accountId));
    const ringing = timedStatus(() => yes.people.send("POST", "/v1/calls", a!, { friendshipId }));
    await waits(suite, yes);
    const block = timedStatus(() => on.people.block(a!, b!));
    const all = { ringing: await ringing, block: await block, blockStored: await blocks(a!.accountId) };
    await end("ROLLBACK");
    console.log("HOLD ring", JSON.stringify(all));
  });
});

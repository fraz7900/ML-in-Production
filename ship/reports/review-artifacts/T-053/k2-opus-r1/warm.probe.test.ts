// A friendship that is not yet warm. One side is blocked, suspended or banned; then the friendship's first day is over.
// What does the friend's socket hear?
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ban, lift, suspend } from "@src/staff/decide.js";

import { delay, kit, RULES, type Kit } from "./kit.js";

describe("warm-up after a decision", () => {
  let k: Kit;
  beforeAll(async () => { k = await kit(); });
  afterAll(async () => { await k?.close(); });

  it.each(["yaarian.v1", "yaarian.v2", "yaarian.v3"])("tells the friend nothing more, as after a block: %s", async (protocol) => {
    const heard: Record<string, string[]> = {};
    for (const way of ["block", "suspend", "ban"] as const) {
      const [friend, gone] = await k.two();
      const request = await k.people.askFriend(friend, gone);
      await k.people.send("POST", `/v1/friend-requests/${request.id}/actions`, gone, { requestId: request.id, action: "accept" });
      const [row] = await k.sql("SELECT id FROM friendships WHERE account_a = $1 AND account_b = $2", [friend.accountId, gone.accountId].sort());
      for (const one of [friend, gone]) {
        const sent = await k.people.send("POST", `/v1/friendships/${row.id}/messages`, one, { friendshipId: row.id, text: "hello" });
        expect(sent.statusCode).toBeLessThan(300);
      }
      const ear = await k.listen(friend, gone, protocol);
      await delay(300);
      ear.told.length = 0;
      if (way === "block") expect((await k.people.block(gone, friend)).statusCode).toBe(204);
      else expect((await (way === "ban" ? ban(k.services, "s1", gone.accountId, { reason: "rules" })
        : suspend(k.services, "s1", gone.accountId, RULES))).answer).toBe("done");
      await delay(500);
      const list = await k.get(friend, gone, "/v1/friendships");
      // The day passes: both have written, so the friendship is warm by age now.
      await k.sql("UPDATE friendships SET since = clock_timestamp() - interval '25 hours' WHERE id = $1", [row.id]);
      await delay(4_000);
      heard[way] = [list, ...ear.told.map((one) => one.what)];
      const [after] = await k.sql("SELECT warmed_up_at IS NOT NULL AS warm, removed_at IS NOT NULL AS removed FROM friendships WHERE id = $1", [row.id]);
      heard[way]!.push(JSON.stringify(after));
      if (way === "ban") await lift(k.services, "s1", gone.accountId);
      ear.socket.terminate();
    }
    console.info(JSON.stringify(heard, null, 1));
    const events = (way: string) => heard[way]!.slice(1, -1);
    expect({ suspend: events("suspend"), ban: events("ban") }).toEqual({ suspend: events("block"), ban: events("block") });
  });
});

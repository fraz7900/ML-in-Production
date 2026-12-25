// Friendships at the end of their first day: a block, a suspension and a ban on one side, a suspension that was there before
// the friendship's day ended and is lifted, one that ends by itself, and pairs of two active people (once, and as early).
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ban, lift, suspend } from "@src/staff/decide.js";

import { delay, kit, RULES, say, type Kit } from "./kit.js";

describe.each([false, true])("warm-up, v3 consent on: %s", (v3) => {
  let k: Kit;
  beforeAll(async () => { k = await kit({ config: { CONSENT_V3_ENABLED: v3 } }); });
  afterAll(async () => { await k?.close(); });
  const dayOver = (id: string, hours = 25) =>
    k.sql("UPDATE friendships SET since = clock_timestamp() - $2 * interval '1 hour' WHERE id = $1", [id, hours]);
  const warm = async (id: string) => (await k.sql("SELECT warmed_up_at IS NOT NULL AS warm FROM friendships WHERE id = $1", [id]))[0].warm as boolean;
  const PROTOCOLS = v3 ? ["yaarian.v1", "yaarian.v2", "yaarian.v3"] : ["yaarian.v1", "yaarian.v2"];

  it.each(PROTOCOLS)("tells the friend nothing, as after a block: %s", async (protocol) => {
    const heard: Record<string, unknown> = {};
    for (const way of ["block", "suspend", "ban"] as const) {
      const { friend, other: gone, id } = await k.newFriends();
      const ear = await k.listen(friend, gone, protocol);
      await delay(300);
      ear.told.length = 0;
      const began = Date.now();
      if (way === "block") expect((await k.people.block(gone, friend)).statusCode).toBe(204);
      else expect((await (way === "ban" ? ban(k.services, "s1", gone.accountId, { reason: "rules" })
        : suspend(k.services, "s1", gone.accountId, RULES))).answer).toBe("done");
      await dayOver(id);
      await delay(3_500);
      // Everything the friend can ask for at the end of the day.
      const asks = [];
      for (const url of ["/v1/friendships", `/v1/friendships/${id}/messages`, `/v1/friendships/${id}/call-consent`, `/v2/friendships/${id}/call-consent`,
        `/v3/friendships/${id}/call-consent`]) asks.push(`${url.replace(id, "ID")} ${await k.get(friend, gone, url)}`);
      const put = await k.people.send("PUT", `/v1/friendships/${id}/call-consent`, friend, { friendshipId: id, enabled: true });
      const ring = await k.people.send("POST", "/v1/calls", friend, { friendshipId: id });
      asks.push(`${put.statusCode} ${put.body}`, `${ring.statusCode} ${ring.body}`);
      await delay(1_500);
      heard[way] = { asks, events: ear.told.map((one) => one.what), pushes: k.pushedTo(friend, gone, began).map((one) => one.what) };
      if (way !== "block") expect(await warm(id)).toBe(false);
      ear.socket.terminate();
    }
    say(`WARM ${protocol}`, heard.block);
    expect({ suspend: heard.suspend, ban: heard.ban }).toEqual({ suspend: heard.block, ban: heard.block });
  });

  it("warms after a lift, and after a suspension that ends by itself, once", async () => {
    const ends: Record<string, unknown> = {};
    for (const way of ["lift", "by itself"]) {
      const { friend, other: gone, id } = await k.newFriends();
      const ears = [await k.listen(friend, gone), await k.listen(gone, friend)];
      await delay(200);
      for (const ear of ears) ear.told.length = 0;
      const until = way === "lift" ? "until_lifted" : new Date(Date.now() + 3_000);
      expect((await suspend(k.services, "s1", gone.accountId, { reason: "rules", until })).answer).toBe("done");
      await dayOver(id);
      await delay(2_000);
      expect([await warm(id), ears[0]!.told.length]).toEqual([false, 0]);
      const began = Date.now();
      if (way === "lift") expect((await lift(k.services, "s1", gone.accountId)).answer).toBe("done");
      const took = await k.until(() => warm(id), 20_000);
      await delay(2_500);
      const [row] = await k.sql("SELECT status FROM accounts WHERE id = $1", [gone.accountId]);
      ends[way] = { took, began: Date.now() - began, status: row.status, friend: ears[0]!.told.map((one) => one.what) };
      for (const ear of ears) ear.socket.terminate();
    }
    say("LIFTED", ends);
  });

  it("warms twelve active pairs once each and at the next turn", async () => {
    const pairs = [];
    for (let n = 0; n < 12; n++) pairs.push(await k.newFriends());
    const ears = [];
    for (const { friend, other } of pairs) ears.push(await k.listen(friend, other), await k.listen(other, friend));
    await delay(400);
    for (const ear of ears) ear.told.length = 0;
    const began = Date.now();
    for (const { id } of pairs) await dayOver(id);
    await k.until(async () => (await Promise.all(pairs.map(({ id }) => warm(id)))).every(Boolean), 10_000);
    const took = Date.now() - began;
    await delay(3_000);
    const counts = ears.map((ear) => ear.told.filter((one) => one.what.includes("consent.updated")).length);
    say("ACTIVE", { took, counts: counts.join(), others: ears.flatMap((ear) => ear.told).filter((one) => !one.what.includes("consent.updated")).length });
    expect(counts).toEqual(ears.map(() => 1));
    expect(took).toBeLessThan(3_000);
    for (const ear of ears) ear.socket.terminate();
  });
});

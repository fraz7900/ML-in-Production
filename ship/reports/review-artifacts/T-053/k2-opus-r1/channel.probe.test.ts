// K2b, the channel on the connection of the session revocations: broken connection, false and flooding messages, a maintenance
// pool without a free connection, very many open requests, a row that the contract refuses, and the times beside a block's.
import { newOpaqueId } from "@yaarian/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ban, suspend } from "@src/staff/decide.js";
import { ENDED_CHANNEL } from "@src/staff/tell.js";

import { delay, kit, RULES, type Kit } from "./kit.js";

const say = (name: string, value: unknown) => process.stderr.write(`${name} ${JSON.stringify(value, null, 1)}\n`);

describe("the channel", () => {
  let k: Kit;
  beforeAll(async () => { k = await kit({ poolMax: 6, pools: true }); });
  afterAll(async () => { await k?.close(); });
  const send = (message: string) => k.sql("SELECT pg_notify($1, $2)", [ENDED_CHANNEL, message]);
  const until = async (is: () => boolean | Promise<boolean>, ms = 5_000) => {
    const began = Date.now();
    while (!await is()) { if (Date.now() - began > ms) return -1; await delay(2); }
    return Date.now() - began;
  };

  it("takes about as long as after a block (20 each)", async () => {
    const took: { block: number[]; decision: number[] } = { block: [], decision: [] };
    for (let n = 0; n < 20; n++) {
      for (const way of ["block", "decision"] as const) {
        const [gone, other] = await k.two();
        await k.people.askFriend(gone, other);
        const ear = await k.listen(other, gone);
        await delay(20);
        ear.told.length = 0;
        const began = performance.now();
        await (way === "block" ? k.people.block(gone, other) : suspend(k.services, "s1", gone.accountId, RULES));
        await until(() => ear.told.length > 0);
        took[way].push(Math.round(performance.now() - began));
        ear.socket.terminate();
      }
    }
    const sorted = (all: number[]) => [...all].sort((a, b) => a - b);
    say("TIMES", { block: sorted(took.block).join(), decision: sorted(took.decision).join() });
  });

  it("hears again after the connection broke, and closes the sockets at once", async () => {
    const [gone, other] = await k.two();
    await k.people.askFriend(gone, other);
    const ear = await k.listen(other, gone);
    const { rowCount } = await k.suite.pool.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = $1 AND query LIKE 'LISTEN%'", [`${k.mark}_pa`]);
    expect(rowCount).toBe(1);
    const closed = await until(() => ear.state.closed !== 0);
    const again = await k.listen(other, gone);
    const goneEar = await k.listen(gone, other);
    await delay(100);
    again.told.length = 0;
    await suspend(k.services, "s1", gone.accountId, RULES);
    const signOut = until(() => goneEar.state.closed !== 0);
    const heard = until(() => again.told.length > 0);
    say("BROKEN", { closedAfter: closed, code: ear.state.closed, heardAfter: await heard, goneClosedAfter: await signOut });
    expect(again.told.map((x) => JSON.parse(x.what).type)).toEqual(["friend.request.updated"]);
    again.socket.terminate();
  });

  it("goes on through junk and a flood, and revocations stay as quick", async () => {
    const [gone, other] = await k.two();
    await k.people.askFriend(gone, other);
    const ear = await k.listen(other, gone);
    const [open, asked] = await k.two();
    await k.people.askFriend(open, asked);
    const askedEar = await k.listen(asked, open);
    await delay(100);
    await suspend(k.services, "s1", gone.accountId, RULES);
    await until(() => ear.told.length > 0);
    const [request] = await k.sql("SELECT id FROM friend_requests WHERE sender = $1", [gone.accountId]);
    const [pending] = await k.sql("SELECT id FROM friend_requests WHERE sender = $1", [open.accountId]);
    ear.told.length = 0;
    askedEar.told.length = 0;
    const junk = ["", " ", "friend", "friend:", "friend:,", "FRIEND:x", `friend:${"a".repeat(7_900)}`, `talk:${"a,".repeat(3_900)}`, "friend:x\ny", "friend:\u{1F600}",
      "talk:'; DROP TABLE accounts;--", "{\"a\":1}", `friend:${pending.id}`, `talk:${request.id}`, `friend:${pending.id},${pending.id}`, `account:${other.accountId}`];
    for (const message of junk) await send(message);
    await delay(300);
    expect([ear.told.length, askedEar.told.length]).toEqual([0, 0]);
    expect(await k.sql("SELECT status FROM friend_requests WHERE id = $1", [pending.id])).toEqual([{ status: "pending" }]);
    // The same id a hundred times in one message is one row.
    await send(`friend:${Array.from({ length: 100 }, () => request.id).join()}`);
    await until(() => ear.told.length > 0);
    await delay(100);
    const once = ear.told.length;
    // A flood of 3000 messages; meanwhile a sign-out must close its socket.
    const [who, friend] = await k.two();
    const whoEar = await k.listen(who, friend);
    const quiet = Date.now();
    await k.people.send("DELETE", "/v1/session", who);
    const calm = await until(() => whoEar.state.closed !== 0);
    void quiet;
    const [who2, friend2] = await k.two();
    const who2Ear = await k.listen(who2, friend2);
    const began = Date.now();
    await k.sql("SELECT pg_notify($1, 'friend:' || $2 || ',x' || n) FROM generate_series(1, 3000) n", [ENDED_CHANNEL, request.id]);
    await k.people.send("DELETE", "/v1/session", who2);
    const flooded = await until(() => who2Ear.state.closed !== 0, 10_000);
    // A true decision behind the flood.
    const [late, waits] = await k.two();
    await k.people.askFriend(late, waits);
    const waitsEar = await k.listen(waits, late);
    waitsEar.told.length = 0;
    await suspend(k.services, "s1", late.accountId, RULES);
    const behind = await until(() => waitsEar.told.some((x) => x.what.includes("cancelled")), 20_000);
    say("FLOOD", { once, signOutCalm: calm, signOutInFlood: flooded, decisionBehindFlood: behind, all: Date.now() - began, health: (await k.people.send("GET", "/health")).statusCode });
    for (const one of [ear, askedEar, waitsEar]) one.socket.terminate();
    expect(once).toBe(1);
  });

  it("tells the other also while the maintenance pool is busy, as a block does", async () => {
    const heard: Record<string, number> = {};
    const held = await Promise.all([0, 1, 2].map(() => k.pools!.maintenance.connect()));
    const dropped = k.logs.length;
    try {
      const ways = await Promise.all((["block", "decision"] as const).map(async (way) => {
        const [gone, other] = await k.two();
        await k.people.askFriend(gone, other);
        const ear = await k.listen(other, gone);
        await delay(50);
        ear.told.length = 0;
        if (way === "block") await k.people.block(gone, other);
        else await suspend(k.services, "s1", gone.accountId, RULES);
        return { way, ear };
      }));
      await delay(3_200); // longer than the 2.5 s for a connection
      for (const one of held) one.release();
      await delay(1_500);
      for (const { way, ear } of ways) { heard[way] = ear.told.length; ear.socket.terminate(); }
    } finally { /* released above */ }
    say("BUSY POOL", { heard, logs: [...new Set(k.logs.slice(dropped))] });
    expect(heard).toEqual({ block: 1, decision: 1 });
  });

  it("tells everybody when very many requests end at once", async () => {
    const [gone] = await k.two();
    const last = await k.two();
    // 600 people have asked the one who goes; twelve of them, spread over the ids, are connected.
    await k.sql(`INSERT INTO accounts (id, handle, terms_version, declared_adult) SELECT 'acct_many' || lpad(n::text, 19, '0'), 'many_' || n, '2026-12-16', true FROM generate_series(1, 588) n`);
    await k.sql(`INSERT INTO friend_requests (id, sender, recipient, intro_prompt_id, created_at, expires_at)
      SELECT 'freq_' || substr(md5(n::text), 1, 24), 'acct_many' || lpad(n::text, 19, '0'), $1, 'new_here', now(), now() + interval '7 days' FROM generate_series(1, 588) n`, [gone.accountId]);
    const ears = [];
    for (let n = 0; n < 12; n++) {
      const [one] = n === 0 ? last : await k.two();
      await k.people.askFriend(one!, gone);
      ears.push(await k.listen(one!, gone));
    }
    await delay(200);
    for (const ear of ears) ear.told.length = 0;
    const before = k.logs.length;
    const began = Date.now();
    const answer = await suspend(k.services, "s1", gone.accountId, RULES);
    const took = Date.now() - began;
    await delay(3_000);
    const heard = ears.map((ear) => ear.told.length);
    for (const ear of ears) ear.socket.terminate();
    say("MANY", { answer, took, heard, logs: k.logs.length - before, first: k.logs[before] });
    expect(heard).toEqual(ears.map(() => 1));
  });

  it("a request that the contract refuses stops a decision, and what follows it in a message", async () => {
    const [gone, first] = await k.two();
    const [second] = await k.two();
    await k.people.askFriend(first, gone);
    await k.people.askFriend(second, gone);
    await k.sql("UPDATE friend_requests SET intro_prompt_id = 'retired_prompt' WHERE sender = $1", [first.accountId]);
    const answer = await ban(k.services, "s1", gone.accountId, { reason: "rules" }).then((x) => x.answer, (error: Error) => `throws ${error.message}`);
    say("REFUSED ROW", { answer, status: await k.sql("SELECT status FROM accounts WHERE id = $1", [gone.accountId]), id: newOpaqueId("freq").length });
  });
});

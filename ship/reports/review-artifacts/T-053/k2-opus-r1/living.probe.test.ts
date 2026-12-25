// The living account of the line, and ids that are none. Then: the same suspension twice, a lift a moment later, and what the
// suspended person can still do.
import { randomUUID } from "node:crypto";

import { newOpaqueId } from "@yaarian/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ban, lift, preserve, suspend } from "@src/staff/decide.js";
import { againOn503, type Person } from "@src/test-call-ends.js";

import { delay, kit, RULES, type Kit } from "./kit.js";

describe("the living account", () => {
  let k: Kit;
  beforeAll(async () => { k = await kit({ poolMax: 6 }); });
  afterAll(async () => { await k?.close(); });
  const told = (work: Promise<object>) => work.then((x) => JSON.stringify(x), (error: Error) => `throws ${error.message}`);
  const lines = async (id: string) => (await k.sql("SELECT action, account_id FROM staff_log WHERE account_id = $1 ORDER BY n", [id])).map((row) => row.action);
  // The phone registers again: a new living account of the same line.
  const next = async (who: Person): Promise<Person> => {
    const reply = await againOn503(await k.people.closing(who));
    expect(reply.statusCode).toBe(201);
    return reply.json<Person>();
  };

  it("finds it over several replacements, from every id of the line", async () => {
    const first = await k.people.person();
    const second = await next(first);
    const third = await next(second);
    const fourth = await next(third);
    for (const id of [first, second, third]) {
      expect(await suspend(k.services, "s1", id.accountId, RULES)).toEqual({ answer: "done", successor: fourth.accountId });
    }
    expect(await ban(k.services, "s1", fourth.accountId, { reason: "rules" })).toEqual({ answer: "done" });
    expect(await suspend(k.services, "s1", first.accountId, RULES)).toEqual({ answer: "banned", successor: fourth.accountId });
    expect(await lines(fourth.accountId)).toEqual(["suspend", "suspend", "suspend", "ban"]);
    expect([await lines(first.accountId), await lines(second.accountId)]).toEqual([[], []]);
  });

  it("does nothing for ids that are none", async () => {
    const before = await k.sql("SELECT count(*)::int AS n FROM staff_log");
    const got: Record<string, string> = {};
    for (const id of ["", " ", "x", newOpaqueId("acct"), newOpaqueId("rpt"), newOpaqueId("freq"), "acct_'; DROP TABLE accounts; --", "acct_\0", "a".repeat(100_000), "%"]) {
      got[JSON.stringify(id.slice(0, 34))] = [await told(suspend(k.services, "s1", id, RULES)), await told(lift(k.services, "s1", id)), await told(preserve(k.services, "s1", id))].join(" | ");
    }
    process.stderr.write(`IDS ${JSON.stringify(got, null, 1)}\n`);
    expect(await k.sql("SELECT count(*)::int AS n FROM staff_log")).toEqual(before);
  });

  it("is met while phones register again at any moment", async () => {
    const results: string[] = [];
    // Four phones at a time, each with a decision at a moment of its own.
    for (let round = 0; round < 5; round++) {
      await Promise.all([0, 1, 2, 3].map(async (n) => {
        const old = await k.people.person();
        const register = await k.people.closing(old);
        const [reply, decision] = await Promise.all([againOn503(register), delay(round * 6 + n * 4).then(() => told(suspend(k.services, "s1", old.accountId, RULES)))]);
        const rows = await k.sql("SELECT a.id, a.status FROM accounts a WHERE id = $1 OR line_id = (SELECT line_id FROM accounts WHERE id = $1) ORDER BY lock_seq", [old.accountId]);
        const living = rows.find((row) => row.status !== "closed");
        const all = (await Promise.all(rows.map((row) => lines(row.id as string)))).flat();
        results.push(`${reply.statusCode} ${rows.map((row) => row.status).join("+")} ${decision.replace(/acct_[\w-]+/, "NEXT")} lines ${all.length}`);
        if (decision.includes("done")) {
          expect(living?.status).toBe("suspended");
          expect(await lines(living!.id as string)).toEqual(["suspend"]);
        } else expect(all).toEqual([]);
      }));
    }
    process.stderr.write(`MOMENTS ${JSON.stringify(results.sort(), null, 1)}\n`);
  });

  it("the same suspension twice stores and writes a second time (D-503: what changes nothing writes no line)", async () => {
    const [gone] = await k.two();
    const answers = [await told(suspend(k.services, "s1", gone.accountId, RULES)), await told(suspend(k.services, "s1", gone.accountId, RULES))];
    process.stderr.write(`TWICE ${JSON.stringify([answers, await lines(gone.accountId)])}\n`);
    expect(await lines(gone.accountId)).toEqual(["suspend"]);
  });

  it("a lift a moment later: who is told, and what stays", async () => {
    const [gone, other] = await k.two();
    const [blocker, blocked] = await k.two();
    for (const [a, b] of [[gone, other], [blocker, blocked]] as const) {
      await k.people.askFriend(a, b);
      expect((await k.askPractice(a, b)).statusCode).toBeLessThan(300);
    }
    const [ofOther, ofGone, ofBlocked, ofBlocker] = [await k.listen(other, gone), await k.listen(gone, other), await k.listen(blocked, blocker), await k.listen(blocker, blocked)];
    await delay(300);
    for (const ear of [ofOther, ofGone, ofBlocked, ofBlocker]) ear.told.length = 0;
    await k.people.block(blocker, blocked);
    const inside = { pool: k.suite.pool, delivery: k.services.delivery };
    await suspend(inside, "s1", gone.accountId, RULES);
    await lift(inside, "s1", gone.accountId);
    await delay(3_500);
    const text = { other: ofOther.told.map((x) => x.what), blocked: ofBlocked.told.map((x) => x.what), gone: ofGone.told.map((x) => x.what),
      goneSocket: ofGone.state.closed, blocker: ofBlocker.told.map((x) => x.what) };
    process.stderr.write(`LIFTED ${JSON.stringify(text, null, 1)}\n`);
    expect(text.other).toEqual(text.blocked);
    for (const ear of [ofOther, ofGone, ofBlocked, ofBlocker]) ear.socket.terminate();
  });

  it("the suspended person: keeps the sign-in, is told, can do nothing; after a lift nothing comes back", async () => {
    const [gone, other] = await k.two();
    const friendshipId = await k.people.enabled(gone, other);
    const [, third] = await k.two();
    await k.people.askFriend(gone, third);
    await k.askPractice(third, gone);
    const signIns = await k.sql("SELECT count(*)::int AS n FROM sessions WHERE account_id = $1", [gone.accountId]);
    expect((await suspend(k.services, "s1", gone.accountId, { reason: "spam", until: new Date(Date.now() + 86_400_000) })).answer).toBe("done");
    expect(await k.sql("SELECT count(*)::int AS n FROM sessions WHERE account_id = $1", [gone.accountId])).toEqual(signIns);
    const tries = async () => {
      const out: Record<string, string> = {};
      const go = async (method: "GET" | "POST" | "PUT", url: string, body?: object) => {
        const reply = await k.people.send(method, url, gone, body);
        out[`${method} ${url.replace(friendshipId, "F").replace(third.accountId, "T")}`] = `${reply.statusCode} ${k.bare(reply.body, gone, other).slice(0, 110)}`;
      };
      await go("GET", "/v1/account/status");
      for (const url of ["/v1/friendships", "/v1/friend-requests", "/v1/talk-requests", "/v1/discovery", "/v1/me/profile", "/v1/me/call-settings", `/v1/friendships/${friendshipId}/messages`]) await go("GET", url);
      await go("POST", "/v1/friend-requests", { to: third.accountId, introPromptId: "new_here" });
      await go("POST", "/v1/talk-requests", { kind: "practice", language: "en", promptId: "practice_short", to: third.accountId, idempotencyKey: randomUUID() });
      await go("POST", `/v1/friendships/${friendshipId}/messages`, { friendshipId, text: "hello" });
      await go("POST", "/v1/calls", { friendshipId });
      await go("POST", "/v1/blocks", { accountId: third.accountId });
      await go("POST", "/v1/session/renew", {});
      return out;
    };
    const suspended = await tries();
    expect(await k.app.injectWS("/v1/events", { headers: { "sec-websocket-protocol": `yaarian.v1, ${gone.sessionToken}` } }).then(() => "open", (e: Error) => e.message)).toContain("403");
    await lift(k.services, "s1", gone.accountId);
    await delay(3_500);
    process.stderr.write(`PERSON ${JSON.stringify({ suspended, lifted: await tries() }, null, 1)}\n`);
    expect((await k.sql("SELECT status FROM friend_requests WHERE sender = $1 AND recipient = $2 UNION ALL SELECT status FROM talk_requests WHERE recipient = $1", [gone.accountId, third.accountId])).map((x) => x.status))
      .not.toContain("pending");
  });
});

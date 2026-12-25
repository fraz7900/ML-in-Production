// A storm of 15 s: eight people, 16 at a time ask, answer, ring, block, consent, register again; staff suspend, ban and lift them
// from a pool of their own. Then: no deadlock, nothing open at a barred person, and each status as its last line says.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ban, lift, suspend } from "@src/staff/decide.js";
import type { Person } from "@src/test-call-ends.js";

import { delay, kit, RULES, type Kit } from "./kit.js";

describe("decisions beside everything else", () => {
  let k: Kit;
  beforeAll(async () => { k = await kit({ poolMax: 4, pools: true }); });
  afterAll(async () => { await k?.close(); });

  // The same storm with no staff at all says how many 503 the requests give each other.
  it.each(["with staff", "without staff"])("keeps its order: %s", async (who) => {
    const people: Person[] = [];
    for (let n = 0; n < 4; n++) people.push(...await k.two());
    const [fa, fb] = [people[0]!, people[1]!];
    const friendshipId = await k.people.enabled(fa, fb);
    const deadlocks = async () => Number((await k.sql("SELECT deadlocks FROM pg_stat_database WHERE datname = current_database()"))[0].deadlocks);
    const before = await deadlocks();
    const seen: Record<string, number> = {};
    const count = (name: string) => { seen[name] = (seen[name] ?? 0) + 1; };
    const any = <T>(all: T[]): T => all[Math.floor(Math.random() * all.length)]!;
    const end = Date.now() + 15_000;
    const person = async () => {
      while (Date.now() < end) {
        const [a, b] = [any(people), any(people)];
        if (a === b) continue;
        const pick = Math.random();
        const [name, reply] = pick < 0.35 ? ["friend", await k.people.send("POST", "/v1/friend-requests", a, { to: b.accountId, introPromptId: "new_here" })]
          : pick < 0.7 ? ["practice", await k.askPractice(a, b)]
          : pick < 0.8 ? ["ring", await k.people.send("POST", "/v1/calls", fa, { friendshipId })]
          : pick < 0.9 ? ["message", await k.people.send("POST", `/v1/friendships/${friendshipId}/messages`, fb, { friendshipId, text: "x" })]
          : pick < 0.92 ? ["block", await k.people.block(a, b)] : ["list", await k.people.send("GET", "/v1/talk-requests", a)];
        count(`${name} ${reply.statusCode}`);
        await k.sql("DELETE FROM blocks");
      }
    };
    const staff = async () => {
      while (Date.now() < end) {
        const { accountId } = any(people);
        const pick = Math.random();
        const [name, answer] = await (pick < 0.35 ? suspend(k.services, "s1", accountId, RULES).then((x) => ["suspend", x.answer])
          : pick < 0.45 ? ban(k.services, "s1", accountId, { reason: "rules" }).then((x) => ["ban", x.answer])
          : lift(k.services, "s1", accountId).then((x) => ["lift", x.answer])).catch((error: Error) => ["throws", error.message]);
        count(`${name} ${answer}`);
        await delay(Math.random() * 40);
      }
    };
    await Promise.all([...Array.from({ length: 12 }, person), ...Array.from({ length: who === "with staff" ? 4 : 0 }, staff)]);
    await delay(4_000);
    const deadlocked = await deadlocks() - before;
    process.stderr.write(`STORM ${who} ${JSON.stringify({ seen, deadlocked }, null, 1)}\n`);
    expect(deadlocked).toBe(0);
    expect(Object.keys(seen).filter((name) => /throws/.test(name))).toEqual([]);
    const wrong = await k.sql(`SELECT a.id FROM accounts a JOIN LATERAL (SELECT action FROM staff_log WHERE account_id = a.id ORDER BY n DESC LIMIT 1) l ON true
      WHERE a.status <> CASE l.action WHEN 'suspend' THEN 'suspended' WHEN 'ban' THEN 'banned' ELSE 'active' END`);
    expect(wrong).toEqual([]);
    expect(await k.sql(`SELECT 1 FROM accounts a WHERE status <> 'active' AND (EXISTS (SELECT 1 FROM friend_requests WHERE status = 'pending' AND a.id IN (sender, recipient))
      OR EXISTS (SELECT 1 FROM talk_requests WHERE status = 'pending' AND a.id IN (requester, recipient))
      OR EXISTS (SELECT 1 FROM calls WHERE state IN ('ringing','accepted') AND a.id IN (caller, callee)))`)).toEqual([]);
  });
});

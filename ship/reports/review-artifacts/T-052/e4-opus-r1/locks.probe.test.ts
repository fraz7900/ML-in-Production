// A storm with the real loops of the server: people delete their accounts from two phones while the others ask, answer, ring,
// block, consent, report and register again, and staff decide. Then nothing may be open at a person who has gone.
import { createHash, randomBytes } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ban, lift, suspend } from "@src/staff/decide.js";
import type { Person } from "@src/test-call-ends.js";

import { delay, kit, RULES, type Kit } from "./kit.js";

describe("deletions beside everything else", () => {
  let k: Kit;
  beforeAll(async () => { k = await kit({ poolMax: 6, pools: true }); });
  afterAll(async () => { await k?.close(); });

  it.each([1, 2])("keeps its order, run %i", async () => {
    interface Seat { who: Person; other: string; friend?: { with: Person; id: string } }
    const secondPhone = async (who: Person) => {
      const token = `yr1_${randomBytes(32).toString("base64url")}`;
      await k.sql("INSERT INTO sessions VALUES ($1, $2, now() + interval '1 day')", [createHash("sha256").update(token).digest("hex"), who.accountId]);
      return token;
    };
    const pair = async (): Promise<[Seat, Seat]> => {
      const [a, b] = await k.two();
      const id = await k.people.enabled(a, b);
      return [{ who: a, other: await secondPhone(a), friend: { with: b, id } }, { who: b, other: await secondPhone(b), friend: { with: a, id } }];
    };
    const seats: Seat[] = [];
    for (let n = 0; n < 5; n++) seats.push(...await pair());
    const deadlocks = async () => Number((await k.sql("SELECT deadlocks FROM pg_stat_database WHERE datname = current_database()"))[0].deadlocks);
    const before = await deadlocks();
    const seen: Record<string, number> = {};
    const count = (name: string) => { seen[name] = (seen[name] ?? 0) + 1; };
    const any = <T>(all: T[]): T => all[Math.floor(Math.random() * all.length)]!;
    const end = Date.now() + 20_000;
    const slowest: Record<string, number> = {};

    const person = async () => {
      while (Date.now() < end) {
        const [a, b] = [any(seats), any(seats)];
        if (a === b) continue;
        const pick = Math.random();
        const f = a.friend!;
        const began = performance.now();
        const [name, reply] = pick < 0.2 ? ["friend request", await k.people.send("POST", "/v1/friend-requests", a.who, { to: b.who.accountId, introPromptId: "new_here" })]
          : pick < 0.4 ? ["practice", await k.askPractice(a.who, b.who)]
          : pick < 0.55 ? ["ring", await k.people.send("POST", "/v1/calls", a.who, { friendshipId: f.id })]
          : pick < 0.65 ? ["accept", await (async () => {
            const [call] = await k.sql("SELECT id FROM calls WHERE callee = $1 AND state = 'ringing'", [a.who.accountId]);
            return call ? k.people.action(a.who, call.id, "accept") : { statusCode: 0 };
          })()]
          : pick < 0.75 ? ["message", await k.people.send("POST", `/v1/friendships/${f.id}/messages`, a.who, { friendshipId: f.id, text: "x" })]
          : pick < 0.82 ? ["consent", await k.people.send("PUT", `/v1/friendships/${f.id}/call-consent`, a.who, { friendshipId: f.id, enabled: pick < 0.8 })]
          : pick < 0.86 ? ["block", await k.people.block(a.who, b.who)]
          : pick < 0.9 ? ["report", await k.people.send("POST", "/v1/reports", a.who, { targetAccountId: b.who.accountId, context: "profile", category: "other" })]
          : pick < 0.95 ? ["renew", await k.people.send("POST", "/v1/session/renew", a.who)]
          : ["list", await k.people.send("GET", "/v1/talk-requests", a.who)];
        slowest[name] = Math.round(Math.max(slowest[name] ?? 0, performance.now() - began));
        count(`${name} ${reply.statusCode}`);
      }
    };
    const leaver = async (_: unknown, mine: number) => {
      while (Date.now() < end) {
        // Each leaver has two seats of its own.
        const n = mine * 2 + (Math.random() < 0.5 ? 0 : 1);
        const { who, other } = seats[n]!;
        const act = Math.random() < 0.25 ? await k.people.closing(who) : undefined;
        const began = performance.now();
        const replies = await Promise.all([k.people.send("DELETE", "/v1/account", who), k.people.send("DELETE", "/v1/account", { ...who, sessionToken: other }),
          act ? act() : Promise.resolve({ statusCode: 0 })]);
        slowest.delete = Math.round(Math.max(slowest.delete ?? 0, performance.now() - began));
        count(`delete ${replies.map((r) => r.statusCode).join(" ")}`);
        const pairs = await pair();
        seats[n] = pairs[0];
        await delay(Math.random() * 60);
      }
    };
    const staff = async () => {
      while (Date.now() < end) {
        const { accountId } = any(seats).who;
        const pick = Math.random();
        const [name, answer] = await (pick < 0.35 ? suspend(k.services, "s1", accountId, RULES).then((x) => ["suspend", x.answer])
          : pick < 0.45 ? ban(k.services, "s1", accountId, { reason: "rules" }).then((x) => ["ban", x.answer])
          : lift(k.services, "s1", accountId).then((x) => ["lift", x.answer])).catch((error: Error) => ["throws", error.message]);
        count(`${name} ${answer}`);
        await delay(Math.random() * 60);
      }
    };
    await Promise.all([...Array.from({ length: 14 }, person), ...Array.from({ length: 4 }, leaver), ...Array.from({ length: 2 }, staff)]);
    await delay(4_000);
    const deadlocked = await deadlocks() - before;
    process.stderr.write(`STORM ${JSON.stringify({ seen: Object.fromEntries(Object.entries(seen).sort()), slowest, deadlocked }, null, 1)}\n`);
    expect(deadlocked).toBe(0);
    expect(Object.keys(seen).filter((name) => /throws| 500/.test(name))).toEqual([]);
    const gone = "a.id IN (SELECT account_id FROM account_erasures)";
    expect(await k.sql(`SELECT a.id, a.status FROM accounts a WHERE ${gone} AND (a.status = 'active'
      OR EXISTS (SELECT 1 FROM sessions WHERE account_id = a.id)
      OR EXISTS (SELECT 1 FROM friend_requests WHERE status = 'pending' AND a.id IN (sender, recipient))
      OR EXISTS (SELECT 1 FROM talk_requests WHERE status = 'pending' AND a.id IN (requester, recipient))
      OR EXISTS (SELECT 1 FROM calls WHERE state IN ('ringing','accepted') AND a.id IN (caller, callee)))`)).toEqual([]);
    expect(await k.sql("SELECT account_id FROM account_erasures WHERE due_at <> asked_at + interval '720 hours' OR asked_at > now()")).toEqual([]);
  });
});

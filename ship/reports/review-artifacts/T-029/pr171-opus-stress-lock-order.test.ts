// PR #171 Opus: real join checks (allowed, denied, room_started, fail-closed sweep item) racing the pair's other lock classes; no 40P01, no undecided check.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { lockMembership, lockPairKeys, shareAccountRows, transact } from "./db.js";
import { Delivery } from "./delivery.js";
import { createWorld, insertJoin } from "./join-fixtures.js";
import type { RateLimiter } from "./limits.js";
import { drainDetached, processInboxEvent, removeUncheckable } from "./rooms/join-check.js";
import type { Services } from "./services.js";
import { isolatedDatabase } from "./test-db.js";
let db: Awaited<ReturnType<typeof isolatedDatabase>>;
beforeAll(async () => { db = await isolatedDatabase(); }, 15_000);
afterAll(async () => { await drainDetached(db); await db.close(); }, 15_000);
it("no deadlock and no undecided check", async () => {
  const failures: string[] = []; const outcomes: Record<string, number> = {};
  const note = (what: string) => (e: { code?: string; message?: string }) => { failures.push(`${what}:${e.code ?? e.message}`); };
  const nap = () => new Promise((r) => setTimeout(r, Math.random() * 6));
  for (let round = 0; round < 60; round++) {
    const w = await createWorld(db.pool);
    const room = { name: w.id, sid: w.sid, metadata: w.nonce };
    const retained: unknown[] = [];
    const services = { pool: db.pool, config: db.config, delivery: new Delivery(undefined), rate: {} as RateLimiter, warnRoomCleanup: () => undefined,
      warnUnpersistedRemoval: (n: number) => retained.push(n),
      media: { rooms: async () => [room], participants: async () => { throw new Error("down"); }, remove: async () => undefined,
        close: async () => { await nap(); throw new Error("down"); } } } as unknown as Services;
    const good = await insertJoin(db.pool, w); const bad = await insertJoin(db.pool, w, { identity: "cp_other" });
    const started = `EV_${randomUUID()}`;
    await db.pool.query("INSERT INTO livekit_inbox (event_id, kind, event_created_at, room_name, room_sid) VALUES ($1,'room_started',1,$2,$3)", [started, w.id, w.sid]);
    const check = (id: string) => nap().then(() => processInboxEvent(services, id)).then((o) => { outcomes[o] = (outcomes[o] ?? 0) + 1; }, note("check"));
    const ends = round % 2 === 0;
    const pair = round % 3 === 0 ? [w.callee, w.caller] : [w.caller, w.callee];
    await Promise.all([check(good.id), check(bad.id), check(started),
      nap().then(() => removeUncheckable(services, { id: `swp_${randomUUID()}`, roomName: w.id, roomSid: w.sid, identity: w.identity.callee, participantSid: good.participantSid })),
      new Promise((r) => setTimeout(r, Math.random() * 60)).then(() => transact(db.pool, async (c) => { // block
        await lockMembership(c, pair[0]!, pair[1]!); await c.query("INSERT INTO blocks VALUES ($1,$2)", pair);
        await c.query("SELECT 1 FROM calls WHERE id=$1 FOR UPDATE", [w.id]); await nap();
        if (ends) { await c.query("UPDATE calls SET state='ended' WHERE id=$1", [w.id]); await c.query("INSERT INTO room_cleanup (call_id) VALUES ($1) ON CONFLICT (call_id) DO UPDATE SET retry_at=clock_timestamp()", [w.id]); }
      })).catch(note("block")),
      nap().then(() => transact(db.pool, async (c) => { // report
        await lockPairKeys(c, pair, "shared"); await shareAccountRows(c, pair); await nap();
        await c.query("INSERT INTO reports (id, reporter, target, context, category, created_at, retain_until) VALUES ($1,$2,$3,'call','spam',now(),now())", [randomUUID(), ...pair]);
      })).catch(note("report")),
      ...[w.caller, w.callee].map((me) => nap().then(() => transact(db.pool, async (c) => { // own settings
        await lockPairKeys(c, [me], "shared"); await c.query("SELECT status FROM accounts WHERE id=$1 FOR NO KEY UPDATE", [me]); await nap();
        await c.query("UPDATE accounts SET receive_calls = NOT receive_calls WHERE id=$1", [me]);
      })).catch(note("settings"))),
    ]);
    if (retained.length) failures.push("fail-closed upsert not persisted");
  }
  process.stderr.write(`STRESS ${JSON.stringify({ outcomes, failures: failures.slice(0, 5), n: failures.length })}\n`);
  expect(failures).toEqual([]);
}, 90_000);

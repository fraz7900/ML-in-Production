// T-041 S4d, Opus review round 2: random joins, leaves, answers and lock waits around the deciding look, with the REAL join
// check, the REAL end (lockCall, finishCall) and the REAL Postgres locks. Judged when the end's UPDATE is sent.
import { afterAll, beforeAll, expect, it } from "../../projects/yaarian/node_modules/vitest/dist/index.js";

import { Delivery } from "../../projects/yaarian/services/backend/src/delivery.js";
import { createWorld, insertJoin, type World } from "../../projects/yaarian/services/backend/src/join-fixtures.js";
import type { RateLimiter } from "../../projects/yaarian/services/backend/src/limits.js";
import { drainDetached, processInboxEvent } from "../../projects/yaarian/services/backend/src/rooms/join-check.js";
import type { Media } from "../../projects/yaarian/services/backend/src/rooms/media.js";
import { createOccupancy, type Occupancy } from "../../projects/yaarian/services/backend/src/rooms/occupancy.js";
import type { Services } from "../../projects/yaarian/services/backend/src/services.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

const ROUNDS = Number(process.env.RUNS ?? 200);
const CALLS = 3;
interface Session { known: boolean }

let db: Awaited<ReturnType<typeof isolatedDatabase>>;
beforeAll(async () => { db = await isolatedDatabase(); }, 30_000);
afterAll(async () => { await db?.close(); }, 30_000);

it("random swaps around the deciding look: no end with two known people", async () => {
  let state = Number(process.env.SEED ?? 1) * 7_919;
  const random = () => { state = (state * 48_271) % 2_147_483_647; return state / 2_147_483_647; };
  const sleep = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });
  const present = new Map<string, Map<string, Session>>();
  const rooms = new Map<string, { sid: string; nonce: string }>();
  const count = { ended: 0, kept: 0, wrong: 0, unknown: 0, both: 0 };
  let racing = false;

  const onEnd = (id: string) => {
    const here = [...(present.get(id)?.values() ?? [])];
    count.ended += 1;
    if (here.length < 2) return;
    if (here.every((session) => session.known)) count.wrong += 1; else count.unknown += 1;
  };
  const watched = new WeakSet<object>();
  db.pool.on("acquire", (client: { query: (...args: unknown[]) => unknown }) => {
    if (watched.has(client)) return;
    watched.add(client);
    const query = client.query.bind(client);
    client.query = (...args: unknown[]) => {
      const { text, values } = (args[0] ?? {}) as { text?: string; values?: string[] }; // transact sends a query config
      if (text?.startsWith("UPDATE calls SET state = 'ended'")) onEnd(values![0]!);
      return query(...args);
    };
  });

  for (let round = 0; round < ROUNDS; round += 1) {
    await db.pool.query("TRUNCATE calls, livekit_inbox CASCADE");
    present.clear();
    rooms.clear();
    racing = false;
    let now = 0;
    let began = 0;
    const clock = () => (racing ? 33_000 + (performance.now() - began) * 12 : now);
    const loop = createOccupancy();
    const occupancy: Occupancy = {
      arrived(id, identity) {
        const session = present.get(id)?.get(identity);
        if (session) session.known = true;
        loop.arrived(id, identity);
      },
      pass: loop.pass,
    };
    const media: Media = {
      probe: async (id) => rooms.get(id) ?? null, open: async () => "unused", occupied: async () => true,
      close: async (id) => { rooms.delete(id); }, remove: async () => undefined,
      rooms: async (names) => names.flatMap((name) => {
        const room = rooms.get(name);
        return room ? [{ name, sid: room.sid, metadata: room.nonce }] : [];
      }),
      participants: async (id) => {
        if (racing) await sleep(random() * 15);
        const sessions = [...(present.get(id) ?? new Map<string, Session>()).entries()];
        for (const [, session] of sessions) session.known = true;
        if (racing) await sleep(random() * 40);
        return sessions.map(([identity]) => ({ identity, sid: identity }));
      },
    };
    const services: Services = { pool: db.pool, config: db.config, delivery: new Delivery(undefined), rate: {} as RateLimiter,
      media, warnRoomCleanup: () => undefined, occupancy };
    const worlds: World[] = [];
    for (let i = 0; i < CALLS; i += 1) {
      const w = await createWorld(db.pool);
      rooms.set(w.id, { sid: w.sid, nonce: w.nonce });
      present.set(w.id, new Map([[w.identity.caller, { known: true }], [w.identity.callee, { known: true }]]));
      worlds.push(w);
    }
    await occupancy.pass(services, clock);
    for (const w of worlds) {
      const alone = random() < 0.5 ? w.identity.caller : w.identity.callee;
      present.set(w.id, new Map(random() < 0.3 ? [] : [[alone, { known: true }]]));
    }
    for (const second of [3, 12, 21, 30]) { now = second * 1000; await occupancy.pass(services, clock); }

    const enters = async (w: World, identity: string): Promise<void> => {
      present.get(w.id)!.set(identity, { known: false });
      const event = await insertJoin(db.pool, w, { identity });
      await processInboxEvent(services, event.id).catch(() => undefined);
    };
    // Half of the calls: the two change places just before the look, and the first is back while it is on its way.
    const swaps = new Set(worlds.filter(() => random() < 0.5));
    const people = async (w: World, identity: string): Promise<void> => {
      if (swaps.has(w)) {
        await sleep(random() * 8);
        if (present.get(w.id)!.delete(identity)) await sleep(10 + random() * 45);
        await enters(w, identity);
        return;
      }
      await sleep(random() * 45);
      for (let move = 0; move < 3; move += 1) {
        if (present.get(w.id)!.has(identity)) present.get(w.id)!.delete(identity);
        else await enters(w, identity);
        await sleep(random() * 35);
        if (present.get(w.id)!.size === 2 && random() < 0.7) return;
      }
    };
    const holder = async (w: World): Promise<void> => {
      if (random() < 0.5) return;
      await sleep(random() * 50);
      const client = await db.pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [w.id]);
        await sleep(random() * 40);
        await client.query("COMMIT");
      } finally { client.release(); }
    };
    racing = true;
    began = performance.now();
    const moves = worlds.flatMap((w) => [people(w, w.identity.caller), people(w, w.identity.callee), holder(w)]);
    await sleep(random() * 25);
    await occupancy.pass(services, clock).catch(() => undefined);
    await Promise.all(moves);
    await drainDetached(services);
    for (const w of worlds) if (present.get(w.id)!.size === 2) count.both += 1;
    const live = await db.pool.query("SELECT 1 FROM calls WHERE state = 'accepted'");
    count.kept += live.rowCount!;
  }
  console.log(`real locks, ${ROUNDS} rounds: ${JSON.stringify(count)}`);
  expect(count.ended).toBeGreaterThan(ROUNDS / 10);
  expect(count.wrong).toBe(0);
}, 200_000);
